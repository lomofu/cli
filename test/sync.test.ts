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
test("interactive pages clear in place and ignore input during loading", () => {
  const home = root();
  const result = Bun.spawnSync(
    [
      process.execPath,
      "-e",
      String.raw`
        import { PassThrough } from "node:stream";
        import { choose, directions, busy, prompt } from "./src/ui";
        const input = Object.assign(new PassThrough(), {
          isTTY: true, setRawMode() {}, ref() {}, unref() {},
        });
        Object.defineProperty(process, "stdin", { value: input });
        Object.assign(process.stdout, { isTTY: true, columns: 80, rows: 24 });
        const key = async text => { await Bun.sleep(65); input.write(text); };
        const menu = choose("Sync", directions, false);
        await key("1");
        await menu;
        await busy("Reading", async (report) => {
          report(0, 2, "Checking access");
          await key("y\r");
          report(1, 2, "Listing files");
          await Bun.sleep(230);
        });
        const answer = prompt("Send?", { title: "Review", lines: ["1 changed"], details: ["sample"] });
        await key("d\r");
        await key("\x1b");
        await key("\r");
        process.stdout.write("answer=[" + await answer + "]");
      `,
    ],
    {
      env: { HOME: home, TMPDIR: home, TERM: "xterm-256color", NO_COLOR: "1" },
    },
  );
  expect(result.exitCode).toBe(0);
  const out = result.stdout.toString();
  expect(out.slice(out.indexOf("Esc back"), out.indexOf("Reading"))).toContain(
    "\x1b[2K\x1b[1A",
  );
  expect(out).not.toContain("\x1b[2J");
  expect(new Set(out.match(/[⠁-⣿] Reading/g)).size).toBeGreaterThan(1);
  expect(out).toMatch(
    /Checking access[^]*Step 1\/2[^]*Listing files[^]*Step 2\/2/,
  );
  expect(out).toMatch(/Review[^]*sample[^]*Review[^]*answer=\[\]/);
});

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

function snapshotApi(fault = "", action = "publish") {
  const home = root();
  put(home, "gh", '#!/bin/sh\nexec "$BUN" "$FIXTURE" "$@"\n');
  chmodSync(join(home, "gh"), 0o700);
  const result = Bun.spawnSync(
    [
      process.execPath,
      "-e",
      `
    import { openSnapshot } from "./src/repository";
    import { scan } from "./src/snapshot";
    const home = process.env.HOME;
    const counts = [];
    const report = (done, total) => counts.push(done + "/" + total);
    try {
      const remote=await openSnapshot(home, "demo/settings", report);
      if (process.env.ACTION==="download") {
        await remote.download(home+"/snapshot", report);
        const items=scan(home+"/snapshot",false).items;
        if (items.length!==1 || !items[0].executable || items[0].text!=="sample\\n") throw Error("Invalid download");
        console.log(remote.compare(items).files.length);
      } else {
        const plan=remote.compare([
          {path:".zshrc",text:"sample\\n",executable:true,masked:0},
          {path:".zprofile",text:"__LOMO_LOCAL__\\n",executable:false,masked:1},
          {path:".agents/relink.sh",text:"x".repeat(150000),executable:true,masked:0},
        ]);
        console.log((await remote.publish(plan.files, report)).release);
      }
    }catch(e){ console.error(e.message); process.exitCode=1; }
    await Bun.write(home + "/progress", counts.join(" "));
  `,
    ],
    {
      env: {
        BUN: process.execPath,
        FIXTURE: join(process.cwd(), "test/fixtures/gh.ts"),
        PATH: home,
        HOME: home,
        TMPDIR: home,
        FAULT: fault,
        ACTION: action,
      },
    },
  );
  const calls = readFileSync(join(home, "calls"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  return {
    code: result.exitCode,
    counts: readFileSync(join(home, "progress"), "utf8"),
    out: result.stdout.toString().trim(),
    error: result.stderr.toString(),
    calls,
  };
}

test("gh api sends only reviewed changes and publishes the branch and tag atomically without Git", () => {
  const { code, out, error, calls, counts } = snapshotApi("workflow");
  expect(counts).toBe("0/2 1/2 0/4 1/4 2/4 3/4");
  expect(error).toBe("");
  expect(code).toBe(0);
  expect(out).toContain("/actions/workflows/snapshot.yml");
  expect(calls.map((c) => c.operation)).toEqual([
    "query Head",
    "repos/demo/settings/git/trees/" + "b".repeat(40) + "?recursive=1",
    "query Head",
    "repos/demo/settings/git/trees",
    "repos/demo/settings/git/commits",
    "mutation Publish",
  ]);
  const tree = calls[3].body;
  expect(tree.base_tree).toBe("b".repeat(40));
  expect(tree.tree.map((e: { path: string }) => e.path)).toEqual([
    "snapshot/.zprofile",
    "snapshot/.agents/relink.sh",
  ]);
  expect(tree.tree[0].content).toBe("__LOMO_LOCAL__\n");
  expect(tree.tree[1].mode).toBe("100755");
  expect(tree.tree[1].content.length).toBe(150000);
  expect(calls[4].body.parents).toEqual(["a".repeat(40)]);
  expect(calls[4].body.tree).toBe("c".repeat(40));
  const input = calls[5].body.variables.input;
  expect(input.repositoryId).toBe("repo-id");
  expect(input.clientMutationId).toMatch(/^snapshot-/);
  expect(input.refUpdates).toEqual([
    {
      name: "refs/heads/config/main",
      beforeOid: "a".repeat(40),
      afterOid: "d".repeat(40),
    },
    {
      name: "refs/tags/" + input.clientMutationId,
      beforeOid: "0".repeat(40),
      afterOid: "d".repeat(40),
    },
  ]);
  const direct = snapshotApi();
  expect(direct.counts).toEndWith("4/5");
  expect(direct.out).toContain("/releases/tag/snapshot-");
  expect(direct.calls.at(-1).body.tag_name).toBe(
    direct.calls[5].body.variables.input.clientMutationId,
  );
  expect(snapshotApi("release").error).toContain("Snapshot saved.");
}, 15000);

test("gh api verifies downloaded files and falls back to complete blobs for truncated text", () => {
  for (const fault of ["", "large"]) {
    const result = snapshotApi(fault, "download");
    expect(result.error).toBe("");
    expect(result.counts).toBe("0/2 1/2 0/1 1/1");
    expect(result.out).toBe("0");
    expect(result.calls).toHaveLength(fault ? 4 : 3);
  }
  const corrupt = snapshotApi("corrupt", "download");
  expect(corrupt.error).toContain("verified");
  expect(corrupt.counts).toEndWith("0/1");
});

test("unsafe or stale snapshots stop before upload and rejected updates cannot create a release", () => {
  for (const fault of [
    "public",
    "partial",
    "link",
    "escape",
    "parent",
    "empty",
    "moved",
    "replaced",
    "denied",
    "race",
  ]) {
    const result = snapshotApi(fault);
    expect(result.code).toBe(1);
    expect(result.error).not.toContain("private-fixture");
    if (fault === "race") {
      expect(result.calls.at(-1).operation).toBe("mutation Publish");
      expect(result.error).toContain("latest branch");
    } else if (fault === "denied") {
      expect(result.error).toContain("gh auth status");
      expect(result.calls.at(-1).operation).toEndWith("/git/trees");
    } else expect(result.calls.some((c) => c.body?.tree)).toBe(false);
  }
}, 15000);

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
