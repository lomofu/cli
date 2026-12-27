import {
  appendFileSync,
  constants,
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { homedir, tmpdir } from "node:os";
import { parseArgs } from "node:util";
import { version } from "../package.json";
import { homeMenu, directions, choose, output, prompt, Back, Quit } from "./ui";
import { setupTools } from "./setup";
import {
  apply,
  changes,
  checked,
  essentials,
  groups,
  listSkills,
  scan,
  write,
  type Mode,
} from "./snapshot";
import { doctor, repositories, skills } from "./tools";
import { checkout, selectRepo } from "./repository";
import { upgrade } from "./upgrade";

const help = `Lomo Fu  /  JARVIS   v${version}

  lomo          Open the menu
  lomo setup    Prepare a new Mac and restore missing settings
  lomo sync     Choose To GitHub or To Local
  lomo upgrade  Update this executable to the latest stable release

  lomo repo     Change the private GitHub repository for Setup and Sync

First launch saves owner/name in ~/.lomo/config.json. Override once with --repo owner/name.
More tools: lomo doctor, lomo skills, lomo repos, lomo preview.
Options: lomo --version, lomo --help.`;

function install(home: string, prefix?: string) {
  if (!import.meta.path.includes("$bunfs"))
    throw Error("Run the compiled executable to install.");
  const bin = resolve(prefix || join(home, ".local"), "bin");
  mkdirSync(bin, { recursive: true });
  const file = join(bin, "lomo");
  if (lstatSync(file, { throwIfNoEntry: false }))
    throw Error("Already installed. Move the existing file first: " + file);
  try {
    copyFileSync(process.execPath, file, constants.COPYFILE_EXCL);
    chmodSync(file, 0o755);
  } catch {
    throw Error("Cannot install here. Use a writable --prefix.");
  }
  output("Installed " + file);
  if (!process.env.PATH?.split(":").includes(bin))
    output("Add " + bin + " to PATH.");
}

function preview(home: string) {
  const plan = scan(home, true);
  const dir = mkdtempSync(join(tmpdir(), "lomo-preview-"));
  for (const item of plan.items) write(dir, item);
  const list = plan.items.map((i) => i.path + "\t" + i.masked);
  writeFileSync(
    join(dir, "REVIEW.txt"),
    [
      "Included files / masked fields",
      ...list,
      "",
      "Skipped",
      ...plan.skipped,
    ].join("\n"),
  );
  output(
    `Local preview · ${plan.items.length} files · ${plan.items.reduce((n, i) => n + i.masked, 0)} masked · ${plan.skipped.length} skipped`,
  );
  output(dir);
}

async function sync(
  home: string,
  mode: Mode,
  repo: string,
  quickSetup = false,
) {
  const work = mkdtempSync(join(tmpdir(), "lomo-"));
  try {
    const remote = checkout(work, repo);
    const snapshot = checked(remote.path, "snapshot");
    const upload = mode === "publish";
    const source = upload ? home : snapshot;
    const destination = upload ? snapshot : home;
    if (!upload && !existsSync(source))
      throw Error("No snapshot. Publish from your original machine first.");
    const title =
      mode === "setup" ? "Setup" : upload ? "To GitHub" : "To Local";
    const available = groups.filter((group) =>
      group.files.some((path) => existsSync(join(source, path))),
    );
    const primary = available.filter((group) => essentials.includes(group));
    const chosen = quickSetup
      ? primary
      : (
          await choose(
            title,
            available.map((g) => ({ ...g, extra: !essentials.includes(g) })),
          )
        ).map((i) => available[i]);
    if (!chosen.length) {
      output(
        "No standard settings found. Open Sync and choose More for other files.",
      );
      return;
    }
    const paths = chosen.some((g) => g.name === "Skills")
      ? listSkills(source)
      : [];
    let skills = paths;
    let plan: ReturnType<typeof changes>;
    let inventory: ReturnType<typeof scan>;
    const review = join(work, "review");
    for (;;) {
      inventory = scan(source, upload, chosen, skills);
      plan = changes(inventory, destination, mode);
      const { files, links } = plan;
      output("\n" + title + "   " + remote.repo + " @ " + remote.revision);
      output(
        chosen
          .map((g) =>
            g.name === "Skills" ? "Skills (" + skills.length + ")" : g.name,
          )
          .join(" · "),
      );
      if (inventory.skipped.length) {
        output(
          "Skipped " +
            inventory.skipped.length +
            " unsafe or unsupported items.",
        );
      }
      if (!files.length && !links.length) {
        if (inventory.skipped.length) output(inventory.skipped.join("\n"));
        output(
          mode === "setup"
            ? "No missing files. Existing settings kept."
            : "Already up to date. No changes.",
        );
        return;
      }
      const added = files.filter((f) => f.before === null).length;
      const masked = files.reduce((n, f) => n + f.masked, 0);
      output(
        added +
          " new · " +
          (files.length - added) +
          " changed · " +
          links.length +
          " links" +
          (masked
            ? " · " +
              masked +
              (masked === 1 ? " masked field" : " masked fields")
            : ""),
      );
      if (upload) {
        for (const f of files) write(review, f);
        output(
          "Check the masked files for missed secrets before sending.\n" +
            review,
        );
      } else {
        output(
          mode === "setup"
            ? "Existing files stay untouched."
            : "Changed files will be backed up first.",
        );
        output("Review trusted settings and scripts here: " + snapshot);
      }
      const question = upload
        ? "Send to GitHub?"
        : mode === "setup"
          ? "Restore missing files?"
          : "Apply to this Mac?";
      let answer: string;
      do {
        answer = (
          await prompt(
            question +
              " [y] yes  [d] details  " +
              (paths.length ? "[s] pick skills  " : "") +
              "[Enter] cancel",
          )
        ).toLowerCase();
        if (answer === "d") {
          for (const f of files)
            output(
              (f.before === null ? "  +  " : "  ~  ") +
                f.path +
                (f.masked ? "  [" + f.masked + " masked]" : ""),
            );
          for (const link of links) output("  @  " + link.alias);
          for (const skipped of inventory.skipped)
            output("  !  Skipped  " + skipped);
        }
      } while (answer === "d");
      if (answer === "s" && paths.length) {
        skills = (
          await choose(
            "Skills",
            paths.map((p) => ({
              name: p.split("/")[2],
              detail: p.split("/")[0],
            })),
          )
        ).map((i) => paths[i]);
        if (upload) rmSync(review, { recursive: true, force: true });
        continue;
      }
      if (answer !== "y" && answer !== "yes" && answer !== mode) {
        output("Cancelled.");
        return;
      }
      break;
    }
    apply(destination, mode, plan);
    if (!upload) {
      if (inventory.items.some((item) => item.text.includes("__LOMO_LOCAL__")))
        output(
          "Local-only fields were preserved or omitted. Check Git identity and supply missing credentials separately.",
        );
      if (
        plan.files.some(
          (f) => f.path === ".zshrc" || f.path.startsWith(".config/zed/"),
        )
      )
        output(
          "Open a new terminal to load restored shell settings. Editor apps and fonts install separately.",
        );
    }
    const revision = upload ? remote.publish() : remote.revision;
    const state = checked(home, ".lomo/logs");
    mkdirSync(state, { recursive: true, mode: 0o700 });
    appendFileSync(
      checked(home, ".lomo/logs/history.log"),
      [new Date().toISOString(), mode, remote.repo, revision].join(" ") + "\n",
      { mode: 0o600 },
    );
    output("JARVIS  ›  Complete  ·  " + revision);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function main() {
  process.umask(0o077);
  const { positionals, values } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
      repo: { type: "string" },
      prefix: { type: "string" },
    },
  });
  if (values.version) return output(version);
  if (values.help || (!positionals.length && !process.stdin.isTTY))
    return output(help);
  const home = realpathSync(homedir());
  const repository = () => selectRepo(home, values.repo);
  const cmd = positionals[0];
  if (positionals.length > (cmd === "config" || cmd === "skills" ? 2 : 1))
    throw Error("Use lomo --help.");
  if (cmd === "config" && positionals[1]) {
    const mode = positionals[1];
    if (mode === "preview") return preview(home);
    if (mode === "publish" || mode === "sync" || mode === "setup")
      return sync(home, mode, await repository());
    throw Error("Unknown config action. Use lomo --help.");
  }
  switch (cmd) {
    case undefined:
    case "config":
    case "setup":
    case "sync": {
      const repo = await repository();
      for (;;) {
        const setup =
          cmd === "setup" ||
          (!cmd && (await choose("Home", homeMenu, false))[0] === 0);
        try {
          if (setup) {
            if (await setupTools(home))
              return await sync(home, "setup", repo, true);
            output("Cancelled.");
            return;
          }
          for (;;) {
            const direction = (await choose("Sync", directions, false))[0];
            try {
              return await sync(
                home,
                direction === 0 ? "publish" : "sync",
                repo,
              );
            } catch (e) {
              if (!(e instanceof Back)) throw e;
            }
          }
        } catch (e) {
          if (cmd || !(e instanceof Back)) throw e;
        }
      }
    }
    case "repo":
      await selectRepo(home, undefined, true);
      return;
    case "repos":
      return output(repositories(process.cwd()));
    case "doctor":
      return output(doctor(home));
    case "skills":
      return output(skills(home, positionals[1]));
    case "install":
      return install(home, values.prefix);
    case "upgrade":
      if (values.prefix !== undefined || values.repo !== undefined)
        throw Error("Run lomo upgrade without --prefix or --repo.");
      output("JARVIS  ›  Checking GitHub for the latest Lomo release…");
      return output(upgrade(process.execPath));
    case "preview":
      return preview(home);
    case "publish":
      return sync(home, "publish", await repository());
    default:
      throw Error("Unknown command. Use lomo --help.");
  }
}

try {
  await main();
} catch (error) {
  if (error instanceof Back || error instanceof Quit) process.exit(0);
  process.stderr.write(
    "JARVIS  ›  " +
      (error instanceof Error ? error.message : "Operation stopped.") +
      "\n",
  );
  process.exitCode = 1;
}
