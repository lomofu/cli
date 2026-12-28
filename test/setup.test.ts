import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { latestLts } from "../src/setup";
import { essentials, groups, scan } from "../src/snapshot";
import { homeMenu, directions } from "../src/ui";
import { restore } from "../src/privacy";

test("the first two menus are short and standard sync isolates Claude Code", () => {
  expect(homeMenu.map((item) => item.name)).toEqual(["Setup", "Sync"]);
  expect(directions.map((item) => item.name)).toEqual([
    "To GitHub",
    "To Local",
  ]);
  expect(essentials.map((g) => g.name)).toEqual([
    "Zed",
    "Zsh",
    "Global agent config",
    "Skills",
    "Codex",
    "Claude Code",
    "Ghostty",
  ]);
  const dir = mkdtempSync(join(tmpdir(), "lomo-groups-"));
  try {
    for (const folder of [".claude", ".gemini"]) {
      mkdirSync(join(dir, folder));
      writeFileSync(join(dir, folder, "settings.json"), "{}");
    }
    for (const upload of [true, false]) {
      expect(scan(dir, upload, essentials).items.map((i) => i.path)).toEqual([
        ".claude/settings.json",
      ]);
      expect(scan(dir, upload, groups).items).toHaveLength(2);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the newest stable Node LTS wins even when another release is newer", () => {
  expect(
    latestLts([
      { version: "v28.0.0", lts: false },
      { version: "v24.9.0", lts: "Example" },
      { version: "v24.11.1", lts: "Example" },
      { version: "v26.1.0-rc.1", lts: "Preview" },
      { version: "v22.22.0", lts: "Older" },
    ]),
  ).toBe("24.11.1");
  expect(() => latestLts([{ version: "v29.0.0", lts: false }])).toThrow();
});

test("Zed uses a new vfox home only for a missing managed JDK", () => {
  const dir = mkdtempSync(join(tmpdir(), "lomo-zed-"));
  try {
    const legacy = "/.version-fox/cache/java/v-25/java-25";
    const settings = (path: string) =>
      '{\n// keep this\n"lsp":{"jdtls":{"settings":{"java_home":"' +
      path +
      '"}}}}';
    const resolve = (path: string) =>
      restore(
        ".config/zed/settings.json",
        settings("__LOMO_HOME__" + path),
        dir,
        "",
      );
    const active = "/.vfox/sdks/java";
    expect(resolve(legacy)).toBe(settings(dir + legacy));
    for (const jdk of [active, legacy]) {
      mkdirSync(join(dir, jdk, "bin"), { recursive: true });
      writeFileSync(join(dir, jdk, "bin/java"), "");
      expect(resolve(legacy)).toBe(settings(dir + jdk));
    }
    expect(resolve("/tools/jdk")).toBe(settings(dir + "/tools/jdk"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("vfox activates a stable Python through its hook and pnpm uses the LTS prefix", () => {
  const dir = mkdtempSync(join(tmpdir(), "lomo-vfox-"));
  try {
    const ready = ["java", "golang", "nodejs"].map((sdk) => ({
      sdk,
      installed: true,
      active: sdk === "nodejs" ? "24.11.1" : "1.0.0",
    }));
    const after = [
      ...ready,
      { sdk: "python", installed: true, active: "3.14.7" },
    ];
    writeFileSync(
      join(dir, "vfox"),
      `#!/bin/sh
set -eu
case "$*" in
  "ls"|"info python") ;;
  "current --json") if test -f active; then echo '${JSON.stringify({ sdks: after })}'; else echo '${JSON.stringify({ sdks: ready })}'; fi ;;
  "ls python") echo '-> 3.16.0a3'; if test -f installed; then echo '-> 3.14.7'; fi ;;
  "install --yes python@3.14") test ! -e installed && touch installed ;;
  "activate zsh") echo 'export HOOK=enabled' ;;
  "use -g python@3.14.7") test "$HOOK" = enabled && touch active ;;
  "info --json nodejs@24.11.1") printf '{"installed":true,"home":"%s"}' "$HOME" ;;
  "exec nodejs@24.11.1 -- npm install --global --prefix $HOME pnpm@latest") mkdir bin && touch bin/pnpm ;;
  "exec nodejs@24.11.1 -- $HOME/bin/pnpm --version") test -f bin/pnpm ;;
  *) exit 2 ;;
esac
`,
      { mode: 0o700 },
    );
    const result = Bun.spawnSync(
      [
        process.execPath,
        "-e",
        'import { installRuntimes } from "./src/setup"; for (let i=0;i<2;i++) await installRuntimes(process.env.HOME,"24.11.1")',
      ],
      {
        env: { HOME: dir, PATH: dir + ":/usr/bin:/bin", TMPDIR: dir },
      },
    );
    expect(result.stderr.toString()).toBe("");
    expect(result.exitCode).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
