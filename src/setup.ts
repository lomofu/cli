import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checked } from "./snapshot";
import { output, prompt } from "./ui";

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

function command(
  cwd: string,
  tool: string,
  args: string[],
  mode: "run" | "probe" | "interactive" = "run",
) {
  const result = spawnSync(tool, args, {
    cwd,
    encoding: "utf8",
    stdio: mode === "interactive" ? "inherit" : ["ignore", "pipe", "pipe"],
    maxBuffer: 8_000_000,
  });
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
  const script = await download(
    "https://raw.githubusercontent.com/Homebrew/install/" +
      revision +
      "/install.sh",
  );
  if (
    createHash("sha256").update(script).digest("hex") !==
    "1a3e980f037257256f665a6dd3a67091d6f760e62459ea73c1bbd2e454c6530b"
  )
    throw Error("Homebrew installer checksum mismatch. Nothing was executed.");
  const file = join(cwd, "homebrew.sh");
  writeFileSync(file, script, { flag: "wx", mode: 0o600 });
  command(cwd, "/bin/bash", [file], "interactive");
  brewPath();
  if (!Bun.which("brew"))
    throw Error(
      "Homebrew was not found after installation. Retry Setup in a new terminal.",
    );
}

export function installRuntimes(cwd: string, node: string) {
  const vfox = (...args: string[]) => command(cwd, "vfox", args)!;
  command(cwd, "vfox", ["ls"], "probe");
  const current = () => {
    const { sdks } = JSON.parse(vfox("current", "--json")) as {
      sdks: { sdk: string; installed: boolean; active: string }[];
    };
    return new Map(
      sdks.filter((s) => s.installed && s.active).map((s) => [s.sdk, s.active]),
    );
  };
  const active = current();
  for (const [name, version] of [
    ["java", "25"],
    ["nodejs", node],
    ["golang", "latest"],
    ["python", "3.14"],
  ]) {
    const old = active.get(name);
    if (old && (name !== "nodejs" || old === node)) continue;
    output("  Setting up " + name + " " + version + "…");
    if (command(cwd, "vfox", ["info", name], "probe") === null)
      vfox("add", name);
    const installed = () =>
      [
        ...(command(cwd, "vfox", ["ls", name], "probe") ?? "").matchAll(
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
    let exact = installed();
    if (!exact) {
      vfox("install", "--yes", name + "@" + version);
      exact = installed();
    }
    if (!exact) throw Error("No installed version found for " + name + ".");
    // A new Mac has no shell hook yet. Avoid loading the user's startup files.
    command(cwd, "/bin/zsh", [
      "-dfc",
      'eval "$(vfox activate zsh)" && vfox use -g "$1"',
      "zsh",
      name + "@" + exact,
    ]);
  }
  const ready = current();
  if (
    ready.get("nodejs") !== node ||
    !["java", "golang", "python"].every((name) => ready.has(name))
  )
    throw Error(
      "Some vfox runtimes are inactive. Check vfox current and retry Setup.",
    );
  const spec = "nodejs@" + node;
  const info = JSON.parse(vfox("info", "--json", spec));
  if (
    !info.installed ||
    typeof info.home !== "string" ||
    !info.home.startsWith("/")
  )
    throw Error("Could not locate the selected Node.js installation.");
  const pnpm = join(info.home, "bin/pnpm");
  if (!existsSync(pnpm)) {
    output("  Installing pnpm with Node.js " + node + " LTS…");
    vfox(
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
  vfox("exec", spec, "--", pnpm, "--version");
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
  output("\nSetup   1/3   Developer tools");
  if (needBrew)
    output("  Homebrew installer (may ask for administrator approval)");
  if (missing.length) output("  Install with Homebrew   " + missing.join(", "));
  if (plugins.length)
    output(
      "  Zsh   " +
        plugins
          .map(([repo]) =>
            repo === "ohmyzsh/ohmyzsh" ? "Oh My Zsh" : repo.split("/")[1],
          )
          .join(", "),
    );
  output("  vfox   Add missing Java (25), Go and Python (3.14) defaults.");
  output(
    "  Node   Use the latest Node.js LTS as your default and install pnpm there.",
  );
  output("  Next   Sign in to GitHub and restore missing settings.");
  const answer = (
    await prompt("Install tools? [y] yes  [s] settings only  [Enter] cancel")
  ).toLowerCase();
  if (!["y", "yes", "s"].includes(answer)) return false;
  const cwd = mkdtempSync(join(tmpdir(), "lomo-setup-"));
  const mask = process.umask(0o022);
  try {
    if (answer !== "s") {
      const node = latestLts(
        JSON.parse(await download("https://nodejs.org/dist/index.json")),
      );
      if (needBrew) await installBrew(cwd);
      if (missing.length) {
        output("  Installing " + missing.join(", ") + "…");
        command(cwd, "brew", ["install", ...missing]);
      }
      for (const [repo, path] of plugins) {
        const dest = checked(home, ".oh-my-zsh" + (path ? "/" + path : ""));
        if (existsSync(dest))
          throw Error(
            "Existing folder left untouched. Check " +
              dest +
              " before retrying.",
          );
        output("  Installing " + repo.split("/")[1] + "…");
        command(cwd, "git", [
          "-c",
          "core.hooksPath=/dev/null",
          "clone",
          "--depth=1",
          "--quiet",
          "https://github.com/" + repo + ".git",
          dest,
        ]);
      }
      installRuntimes(cwd, node);
    }
    process.umask(mask);
    output("\nSetup   2/3   GitHub");
    if (!Bun.which("gh") || !Bun.which("git"))
      throw Error(
        "Settings need Git and GitHub CLI. Retry Setup with tools enabled.",
      );
    if (
      command(
        cwd,
        "gh",
        ["auth", "status", "--hostname", "github.com", "--active"],
        "probe",
      ) === null
    )
      command(
        cwd,
        "gh",
        [
          "auth",
          "login",
          "--hostname",
          "github.com",
          "--git-protocol",
          "https",
          "--web",
        ],
        "interactive",
      );
    output("\nSetup   3/3   Latest settings");
    return true;
  } finally {
    process.umask(mask);
    rmSync(cwd, { recursive: true, force: true });
  }
}
