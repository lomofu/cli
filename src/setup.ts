import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checked } from "./snapshot";
import { busy, prompt } from "./ui";
import { capture, type Report } from "./command";

const shell = [
  ["ohmyzsh/ohmyzsh", "", "oh-my-zsh.sh"],
  [
    "romkatv/powerlevel10k",
    "custom/themes/powerlevel10k",
    "powerlevel10k.zsh-theme",
  ],
  ...["zsh-autosuggestions", "zsh-syntax-highlighting", "zsh-completions"].map(
    (name) => ["zsh-users/" + name, "custom/plugins/" + name, ".git"],
  ),
];
const formulae = ["git", "gh", "vfox", "uv", "eza", "zoxide"];

export function latestLts(data: unknown): string {
  if (Array.isArray(data)) {
    const releases = data.filter(
      (r) =>
        typeof r?.lts === "string" &&
        r.lts &&
        /^v\d+\.\d+\.\d+$/.test(r.version),
    );
    releases.sort((a, b) =>
      b.version.localeCompare(a.version, "en", { numeric: true }),
    );
    if (releases.length) return releases[0].version.slice(1);
  }
  throw Error("No stable LTS release in the Node.js index.");
}

async function download(url: string) {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(20000),
      redirect: "error",
    });
    if (res.ok) return await res.text();
  } catch {}
  throw Error(
    "Could not reach " +
      new URL(url).hostname +
      ". Check the connection and retry Setup.",
  );
}

async function command(
  cwd: string,
  tool: string,
  args: string[],
  mode: "run" | "probe" | "interactive" = "run",
) {
  const result =
    mode === "interactive"
      ? spawnSync(tool, args, { cwd, stdio: "inherit", encoding: "utf8" })
      : await capture(tool, args, cwd);
  if (result.status === 0) return result.stdout?.trim() ?? "";
  if (mode === "probe") return null;
  throw Error(
    "Could not finish " +
      [tool, ...args].join(" ") +
      ". Check permissions and connectivity, then retry Setup.",
  );
}

function brewPath() {
  if (Bun.which("brew")) return;
  const prefix = ["/opt/homebrew/bin", "/usr/local/bin"].find((dir) =>
    existsSync(join(dir, "brew")),
  );
  if (prefix) process.env.PATH = prefix + ":" + process.env.PATH;
}

async function installBrew(cwd: string) {
  if (process.arch !== "arm64")
    throw Error(
      "Homebrew bootstrap requires Apple silicon. Use an existing Homebrew installation or skip tools.",
    );
  const revision = "1df8e3f87f3a84ebc3ec2ebde1e17fcd44909b68";
  const script = await busy("Downloading Homebrew", () =>
    download(
      "https://raw.githubusercontent.com/Homebrew/install/" +
        revision +
        "/install.sh",
    ),
  );
  if (
    createHash("sha256").update(script).digest("hex") !==
    "1a3e980f037257256f665a6dd3a67091d6f760e62459ea73c1bbd2e454c6530b"
  )
    throw Error("Homebrew installer checksum mismatch. Nothing was executed.");
  const file = join(cwd, "homebrew.sh");
  writeFileSync(file, script, { flag: "wx", mode: 0o600 });
  await command(cwd, "/bin/bash", [file], "interactive");
  brewPath();
  if (!Bun.which("brew"))
    throw Error(
      "Homebrew was not found after installation. Retry Setup in a new terminal.",
    );
}

export async function installRuntimes(
  cwd: string,
  node: string,
  report?: Report,
) {
  const vfox = async (...args: string[]) => (await command(cwd, "vfox", args))!;
  await command(cwd, "vfox", ["ls"], "probe");
  const current = async () => {
    const { sdks } = JSON.parse(await vfox("current", "--json")) as {
      sdks: { sdk: string; installed: boolean; active: string }[];
    };
    return new Map(
      sdks.filter((s) => s.installed && s.active).map((s) => [s.sdk, s.active]),
    );
  };
  const active = await current();
  const runtimes = [
    ["java", "25"],
    ["nodejs", node],
    ["golang", "latest"],
    ["python", "3.14"],
  ];
  for (const [i, [name, version]] of runtimes.entries()) {
    report?.(i, runtimes.length + 1, "Preparing " + name);
    const old = active.get(name);
    if (old && (name !== "nodejs" || old === node)) continue;
    if ((await command(cwd, "vfox", ["info", name], "probe")) === null)
      await vfox("add", name);
    const installed = async () =>
      [
        ...((await command(cwd, "vfox", ["ls", name], "probe")) ?? "").matchAll(
          /->\s+(\d+\.\d+\.\d+(?:\+\d+)?)(?=\s|$)/g,
        ),
      ]
        .map((m) => m[1])
        .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
        .find(
          (v) =>
            version === "latest" ||
            v === version ||
            v.startsWith(version + "."),
        );
    let exact = await installed();
    if (!exact) {
      await vfox("install", "--yes", name + "@" + version);
      exact = await installed();
    }
    if (!exact) throw Error("No installed version found for " + name + ".");
    // A new Mac has no shell hook yet. Avoid loading the user's startup files.
    await command(cwd, "/bin/zsh", [
      "-dfc",
      'eval "$(vfox activate zsh)" && vfox use -g "$1"',
      "zsh",
      name + "@" + exact,
    ]);
  }
  report?.(
    runtimes.length,
    runtimes.length + 1,
    "Verifying runtimes and setting up pnpm",
  );
  const ready = await current();
  if (
    ready.get("nodejs") !== node ||
    !["java", "golang", "python"].every((name) => ready.has(name))
  )
    throw Error(
      "Some vfox runtimes are inactive. Check vfox current and retry Setup.",
    );
  const spec = "nodejs@" + node;
  const info = JSON.parse(await vfox("info", "--json", spec));
  if (
    !info.installed ||
    typeof info.home !== "string" ||
    !info.home.startsWith("/")
  )
    throw Error("Could not locate the selected Node.js installation.");
  const pnpm = join(info.home, "bin/pnpm");
  if (!existsSync(pnpm)) {
    await vfox(
      "exec",
      spec,
      "--",
      "npm",
      "install",
      "--global",
      "--prefix",
      info.home,
      "pnpm@latest",
    );
  }
  await vfox("exec", spec, "--", pnpm, "--version");
}

export async function setupTools(home: string) {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw Error("Open Setup in a terminal.");
  if (process.platform !== "darwin") throw Error("Setup supports macOS only.");
  brewPath();
  const needBrew = !Bun.which("brew");
  const missing = formulae.filter((bin) => !Bun.which(bin));
  const plugins = shell.filter(
    ([, path, entry]) => !existsSync(join(home, ".oh-my-zsh", path, entry)),
  );
  const lines = [
    ...(needBrew ? ["Homebrew may ask for administrator approval."] : []),
    ...(missing.length ? ["Install  " + missing.join(", ")] : []),
    ...(plugins.length
      ? [
          "Zsh  " +
            plugins
              .map(([repo]) =>
                repo === "ohmyzsh/ohmyzsh" ? "Oh My Zsh" : repo.split("/")[1],
              )
              .join(", "),
        ]
      : []),
    "Add missing runtimes · Java 25, Go, Python 3.14",
    "Set Node.js LTS as default and install pnpm.",
  ];
  const answer = (
    await prompt("Install tools?", {
      title: "Setup  ·  Developer tools",
      lines,
      note: "Next, sign in to GitHub and restore missing settings.",
      actions: "y install   s settings only   Enter cancel",
    })
  ).toLowerCase();
  if (!["y", "yes", "s"].includes(answer)) return false;
  const cwd = mkdtempSync(join(tmpdir(), "lomo-setup-"));
  const mask = process.umask(0o022);
  try {
    if (answer !== "s") {
      const node = latestLts(
        JSON.parse(
          await busy("Checking Node.js LTS", () =>
            download("https://nodejs.org/dist/index.json"),
          ),
        ),
      );
      if (needBrew) await installBrew(cwd);
      if (missing.length) {
        await busy("Installing " + missing.join(", "), () =>
          command(cwd, "brew", ["install", ...missing]),
        );
      }
      for (const [repo, path] of plugins) {
        const dest = checked(home, ".oh-my-zsh" + (path ? "/" + path : ""));
        if (existsSync(dest))
          throw Error(
            "Existing folder left untouched. Check " +
              dest +
              " before retrying.",
          );
        await busy("Installing " + repo.split("/")[1], () =>
          command(cwd, "git", [
            "-c",
            "core.hooksPath=/dev/null",
            "clone",
            "--depth=1",
            "--quiet",
            "https://github.com/" + repo + ".git",
            dest,
          ]),
        );
      }
      await busy("Developer runtimes", (report) =>
        installRuntimes(cwd, node, report),
      );
    }
    process.umask(mask);
    if (!Bun.which("gh"))
      throw Error("Settings need GitHub CLI. Retry Setup with tools enabled.");
    if (
      (await busy("Checking GitHub sign-in", () =>
        command(
          cwd,
          "gh",
          ["auth", "status", "--hostname", "github.com", "--active"],
          "probe",
        ),
      )) === null
    )
      await command(
        cwd,
        "gh",
        ["auth", "login", "--hostname", "github.com", "--web"],
        "interactive",
      );
    return true;
  } finally {
    process.umask(mask);
    rmSync(cwd, { recursive: true, force: true });
  }
}
