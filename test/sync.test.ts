import { test, expect, afterEach } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  writeFileSync,
  mkdtempSync,
  symlinkSync,
  readFileSync,
  readlinkSync,
  existsSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { scan, changes, apply, checked } from "../src/snapshot";
import { sanitize, restore } from "../src/privacy";
import { selectRepo } from "../src/repository";
import { parse } from "smol-toml";

const roots: string[] = [];
function root() {
  const r = mkdtempSync(join(tmpdir(), "lomo-test-"));
  roots.push(r);
  return r;
}
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
function put(dir: string, path: string, data: string) {
  const p = join(dir, path);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, data);
}
test("setup is additive, sync backs up, links are regenerated, repeats have no changes", () => {
  const home = root(),
    dest = root(),
    store = root();
  put(home, ".zshrc", "export API_KEY=fixture\ncd " + home + "/dev\n");
  put(home, ".agents/AGENTS.md", "shared");
  put(home, ".agents/skills/good/SKILL.md", "hello");
  put(home, ".agents/skills/bad/SKILL.md", "hello");
  put(home, ".agents/skills/bad/hidden.pem", "sensitive");
  mkdirSync(join(home, ".codex/skills"), { recursive: true });
  symlinkSync(
    join(home, ".agents/skills/good"),
    join(home, ".codex/skills/good"),
  );
  const source = scan(home, true);
  expect(source.skipped).toEqual([".agents/skills/bad"]);
  expect(JSON.stringify(source.items)).not.toContain("fixture");
  apply(store, "publish", changes(source, store, "publish"));
  const from = scan(store, false);
  put(dest, ".zshrc", "export API_KEY=mine\n");
  apply(dest, "setup", changes(from, dest, "setup"));
  expect(readFileSync(join(dest, ".zshrc"), "utf8")).toBe(
    "export API_KEY=mine\n",
  );
  expect(readlinkSync(join(dest, ".codex/AGENTS.md"))).toBe(
    join(dest, ".agents/AGENTS.md"),
  );
  expect(readFileSync(join(dest, ".codex/skills/good/SKILL.md"), "utf8")).toBe(
    "hello",
  );
  apply(dest, "sync", changes(from, dest, "sync"));
  expect(readFileSync(join(dest, ".zshrc"), "utf8")).toBe(
    "export API_KEY=mine\ncd " + dest + "/dev\n",
  );
  const backups = join(dest, ".lomo/backups");
  expect(
    readFileSync(join(backups, readdirSync(backups)[0], ".zshrc"), "utf8"),
  ).toBe("export API_KEY=mine\n");
  expect(changes(from, dest, "sync")).toEqual({ files: [], links: [] });
});
test("host trust and MCP credentials cannot move between machines", () => {
  const path = ".codex/config.toml";
  const old =
    '[projects.local]\ntrust_level="local"\n[mcp_servers.demo.http_headers]\nAuthorization="local"\n';
  const data = sanitize(path, old.replaceAll("local", "other"), "/example");
  expect(data.masked).toBe(1);
  expect(data.text).not.toContain("other");
  expect(parse(restore(path, data.text, "/new", old))).toEqual(parse(old));
  expect(restore(path, data.text, "/new", "")).not.toContain("__LOMO_LOCAL__");
  const cfg = sanitize(
    ".agents/mcp.json",
    '{"mcpServers":{"demo":{"headers":{"x":"fixture"}}}}',
    "/old",
  );
  expect(cfg.text).not.toContain("fixture");
  expect(restore(".agents/mcp.json", cfg.text, "/new", "")).not.toContain(
    "__LOMO_LOCAL__",
  );
});
test("reject path escapes, secret-like literals and edits after review", () => {
  const home = root(),
    out = root(),
    src = root();
  symlinkSync(out, join(home, ".config"));
  expect(() => checked(home, ".config/x")).toThrow();
  expect(() => checked(home, "../x")).toThrow();
  expect(() =>
    sanitize("settings.json", '{"token":"fixture"}', home),
  ).toThrow();
  put(src, ".zshrc", "echo clean");
  const plan = changes(scan(src, true), home, "sync");
  put(home, ".zshrc", "late");
  expect(() => apply(home, "sync", plan)).toThrow();
  expect(existsSync(join(out, "x"))).toBe(false);
});

test("Zed keeps JSONC, disabled extensions and the SDK startup file", () => {
  const home = root(),
    store = root(),
    dest = root();
  const folder = "Library/Application Support/Zed/extensions/installed/";
  put(
    home,
    ".config/zed/settings.json",
    '{\n// keep this\n"auto_install_extensions":{"java":false},\n"theme":"Example",\n}',
  );
  put(home, ".config/zed/shell/.zshrc", "source ~/.zshrc");
  put(home, ".config/zed/snippets/ts.json", "{}");
  put(home, folder + "java/extension.toml", "x");
  put(home, folder + "vue/extension.toml", "x");
  put(home, ".config/zed/sdk/project/java.version", "17");
  const plan = scan(home, true);
  expect(plan.skipped).toEqual([]);
  expect(plan.items).toHaveLength(3);
  apply(store, "publish", changes(plan, store, "publish"));
  apply(dest, "setup", changes(scan(store, false), dest, "setup"));
  const text = readFileSync(join(dest, ".config/zed/settings.json"), "utf8");
  expect(text).toContain("// keep this");
  expect(text).toMatch(/"java":\s*false/);
  expect(text).toMatch(/"vue":\s*true/);
  expect(existsSync(join(dest, ".config/zed/shell/.zshrc"))).toBe(true);
});

import { execFileSync } from "node:child_process";
import { doctor, repositories, skills } from "../src/tools";
test("a new machine gets setup guidance before any repository access", () => {
  const home = root();
  const run = (...args: string[]) =>
    Bun.spawnSync(
      [process.execPath, "src/main.tsx", "config", "setup", ...args],
      { env: { HOME: home, PATH: home, TMPDIR: home } },
    );
  expect(run().stderr.toString()).toContain("--repo owner/name");
  const result = run("--repo", "demo/settings");
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr.toString()).toContain("gh auth login");
  expect(existsSync(join(home, ".lomo"))).toBe(false);
  expect(readdirSync(home).some((name) => name.startsWith("lomo-"))).toBe(
    false,
  );
});

test("publish identifies the failed Git step without exposing subprocess output", () => {
  const home = root();
  mkdirSync(join(home, "repo"));
  put(home, "gh", "#!/bin/sh\necho demo/settings\n");
  put(
    home,
    "git",
    `#!/bin/sh
while [ "$1" = -c ]; do shift 2; done
case "$1" in
  remote) echo https://github.com/demo/settings.git ;;
  branch) echo main ;;
  rev-parse) echo abc1234 ;;
  "$FAIL") echo "private-fixture"; echo "private-fixture $DETAIL" >&2; exit 1 ;;
esac
`,
  );
  for (const bin of ["git", "gh"]) chmodSync(join(home, bin), 0o700);
  const failure = (step: string, detail: string) => {
    const result = Bun.spawnSync(
      [
        process.execPath,
        "-e",
        `import { checkout } from "./src/repository";
         try { checkout(process.env.HOME, "demo/settings").publish() }
         catch (e) { console.error(e.message); process.exit(1) }`,
      ],
      {
        env: {
          HOME: home,
          PATH: home,
          TMPDIR: home,
          FAIL: step,
          DETAIL: detail,
        },
      },
    );
    const message = result.stderr.toString();
    expect(result.exitCode).toBe(1);
    expect(message).toContain("git " + step + " failed");
    expect(result.stdout.toString() + message).not.toContain("private-fixture");
    return message;
  };
  expect(failure("add", "No space left on device")).toMatch(/disk space/i);
  expect(failure("commit", "gpg failed to sign the data")).toMatch(/signing/i);
  expect(failure("tag", "tag already exists")).toMatch(/already exists/i);
  expect(failure("push", "rejected (fetch first)")).toMatch(/review/i);
  expect(failure("push", "does not support --atomic push")).toMatch(/atomic/i);
  expect(failure("push", "GH013: repository rule violations")).toMatch(
    /rules/i,
  );
  expect(failure("push", "RPC failed; HTTP 403 curl 22")).toContain(
    "gh auth status",
  );
  expect(failure("push", "RPC failed; curl 92 HTTP/2 stream")).toMatch(
    /connection/i,
  );
  expect(failure("push", "Authentication failed")).toContain("gh auth status");
  expect(failure("push", "unexpected error")).toMatch(/exit 1/);
});

test("local tools find a checkout, show its changes and filter real skill folders", () => {
  const cwd = root();
  const repo = join(cwd, "sample");
  execFileSync("git", ["init", "-qb", "main", repo]);
  expect(repositories(cwd)).toContain("clean");
  put(repo, "file", "hello");
  expect(repositories(cwd)).toMatch(/sample +main +1 pending/);
  put(cwd, ".agents/skills/demo/SKILL.md", "demo");
  expect(skills(cwd, "DEMO")).toContain("~/.agents/skills/demo");
  expect(skills(cwd, "other")).toBe("No matching skills found.");
  expect(doctor(cwd)).toContain("git");
});

test("saved repository stays local and one-time overrides leave it intact", async () => {
  const home = root();
  const path = ".lomo/config.json";
  put(home, path, JSON.stringify({ repo: "demo-1/mac_settings.v2" }));
  expect(await selectRepo(home, "demo/other")).toBe("demo/other");
  expect(await selectRepo(home)).toBe("demo-1/mac_settings.v2");
  expect(scan(home, true).items).toHaveLength(0);
  await expect(selectRepo(home, "demo/..")).rejects.toThrow("owner/name");
  put(home, path, "{");
  await expect(selectRepo(home)).rejects.toThrow("lomo repo");
  expect(readFileSync(join(home, path), "utf8")).toBe("{");
});
