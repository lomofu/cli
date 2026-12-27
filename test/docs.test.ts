import { expect, test } from "bun:test";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";

const skill = "plugins/lomo/skills/lomo-cli/SKILL.md";

test("both marketplaces load the same Lomo skill", () => {
  const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  const codex = json(".agents/plugins/marketplace.json");
  const claude = json(".claude-plugin/marketplace.json");
  for (const [catalog, host, root] of [
    [codex, ".codex-plugin", codex.plugins[0].source.path],
    [claude, ".claude-plugin", claude.plugins[0].source],
  ]) {
    const plugin = json(join(root, host, "plugin.json"));
    expect(plugin.name).toBe(catalog.plugins[0].name);
    expect(`${plugin.name}@${catalog.name}`).toBe("lomo@lomofu");
    expect(join(root, plugin.skills ?? "skills", "lomo-cli/SKILL.md")).toBe(
      skill,
    );
  }
  const header = readFileSync(skill, "utf8").split("---")[1];
  expect(Bun.YAML.parse(header)).toMatchObject({
    name: "lomo-cli",
    description: expect.any(String),
  });
});

test("documentation links and shell examples match the shipped CLI", () => {
  const help = execFileSync("bun", ["src/main.tsx", "--help"], {
    encoding: "utf8",
  });
  const aliases = [
    "lomo config publish",
    "lomo config setup",
    "lomo config sync",
  ];
  for (const cmd of aliases) {
    const result = Bun.spawnSync(
      [
        process.execPath,
        "src/main.tsx",
        ...cmd.split(" ").slice(1),
        "--repo",
        "demo/settings",
      ],
      {
        env: { PATH: "/nonexistent", HOME: "/tmp" },
      },
    );
    expect(result.stderr.toString()).toContain("Missing git");
  }
  for (const page of [
    "README.md",
    "README.zh-CN.md",
    skill,
    "docs/configuration.md",
    "docs/install.md",
  ]) {
    const source = readFileSync(page, "utf8");
    for (const [, link] of source.matchAll(/\]\(([^)]+)\)/g)) {
      if (link.startsWith("https://")) continue;
      const [file, id] = link.split("#");
      const target = file ? join(dirname(page), file) : page;
      expect(existsSync(target)).toBe(true);
      if (id) {
        const ids = Array.from(
          readFileSync(target, "utf8").matchAll(/^#+ (.+)$/gm),
          (m) => m[1].toLowerCase().replaceAll(" ", "-"),
        );
        expect(ids).toContain(id);
      }
    }
    for (const [, example] of source.matchAll(/```sh\n([\s\S]*?)```/g))
      execFileSync("sh", ["-n"], { input: example });
    for (const [, command] of source.matchAll(
      /`(?:TERM=dumb )?(lomo (?:config )?[a-z-]+)/g,
    ))
      expect(help.includes(command) || aliases.includes(command)).toBe(true);
  }
  execFileSync("sh", ["-n", "install.sh"]);
});
