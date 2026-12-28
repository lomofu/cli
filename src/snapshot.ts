import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  linkSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { restore, sanitize, withExtensions } from "./privacy";

const code = "Library/Application Support/Code/User";
export const essentials = [
  {
    name: "Zed",
    detail: "Settings, shortcuts, tasks & extensions",
    files: [
      ".config/zed/settings.json",
      ".config/zed/keymap.json",
      ".config/zed/tasks.json",
      ".config/zed/shell/select-sdk.zsh",
      ".config/zed/shell/.zshrc",
      ".config/zed/themes",
      ".config/zed/snippets",
      ".config/zed/debug.json",
      ".config/zed/snippets.json",
    ],
  },
  {
    name: "Zsh",
    detail: "Shell profile and Powerlevel10k",
    files: [".zshrc", ".zprofile", ".zshenv", ".p10k.zsh"],
  },
  {
    name: "Global agent config",
    detail: "Instructions, MCP & shared agents",
    files: [
      ".agents/AGENTS.md",
      ".agents/relink.sh",
      ".agents/mcp.json",
      ".agents/agents",
      ".agents/docs/harness",
    ],
  },
  {
    name: "Skills",
    detail: "Shared & editor-specific skills",
    files: [".agents/skills", ".codex/skills", ".gemini/skills"],
  },
  {
    name: "Codex",
    detail: "Preferences, MCP & subagents",
    files: [".codex/config.toml", ".codex/agents"],
  },
  {
    name: "Claude Code",
    detail: "Settings and CLAUDE.md",
    files: [".claude/settings.json", ".claude/CLAUDE.md"],
  },
  {
    name: "Ghostty",
    detail: "Terminal settings",
    files: [
      "Library/Application Support/com.mitchellh.ghostty/config.ghostty",
      ".config/ghostty/config",
    ],
  },
];
export const groups = [
  ...essentials,
  {
    name: "Git",
    detail: "Preferences & global ignores",
    files: [".gitconfig", ".gitignore_global", ".config/git/ignore"],
  },
  {
    name: "Other agents",
    detail: "Gemini and OpenCode",
    files: [
      ".gemini/settings.json",
      ".gemini/agents",
      ".config/opencode/opencode.json",
      ".config/opencode/opencode.jsonc",
    ],
  },
  {
    name: "VS Code",
    detail: "Settings & keybindings",
    files: [code + "/settings.json", code + "/keybindings.json"],
  },
  {
    name: "vfox",
    detail: "Runtime version pins",
    files: [
      ".version-fox/.tool-versions",
      ".version-fox/.vfox.toml",
      ".vfox/.vfox.toml",
      ".vfox/.tool-versions",
    ],
  },
];
export type Mode = "publish" | "setup" | "sync";
export const maxFileBytes = 2_000_000;
export type Item = {
  path: string;
  text: string;
  masked: number;
  executable: boolean;
};
type Link = { alias: string; target: string };
type Plan = { items: Item[]; links: Link[]; skipped: string[] };
const stat = (p: string) => lstatSync(p, { throwIfNoEntry: false });
const valid = /^[\p{L}\p{N}_@.()+ ,-]+$/u;
const safeName = (s: string) => valid.test(s) && s !== ".." && s !== ".";
const decoder = new TextDecoder("utf-8", { fatal: true });

export function checked(root: string, path: string) {
  let p = root;
  for (const name of path.split("/")) {
    if (!safeName(name)) throw Error("Unsupported path");
    p = join(p, name);
    if (stat(p)?.isSymbolicLink()) throw Error("Unexpected symbolic link");
  }
  return p;
}

function capture(root: string, path: string, upload: boolean): Item {
  const p = checked(root, path);
  const meta = stat(p);
  if (
    !meta?.isFile() ||
    meta.size > maxFileBytes ||
    /\.(pem|p12|key|env|pfx|kdbx)$|credentials|passwords|private[-_]?key/i.test(
      path,
    )
  )
    throw Error("Not a portable text file");
  let data = decoder.decode(readFileSync(p));
  if (upload && path === ".config/zed/settings.json") {
    const dir = checked(
      root,
      "Library/Application Support/Zed/extensions/installed",
    );
    if (stat(dir)?.isDirectory()) {
      const ids = readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && /^[a-z0-9][a-z0-9_-]*$/i.test(e.name))
        .map((e) => e.name)
        .sort();
      data = withExtensions(data, ids);
    }
  }
  if (data.includes("\0")) throw Error("Binary file");
  const content = upload
    ? sanitize(path, data, root)
    : { text: data, masked: 0 };
  return { path, executable: !!(meta.mode & 0o100), ...content };
}

function skill(root: string, path: string, upload: boolean): Item[] {
  const results: Item[] = [];
  for (const entry of readdirSync(checked(root, path), {
    withFileTypes: true,
  })) {
    const name = entry.name;
    if (
      name.startsWith(".") ||
      ["__pycache__", "node_modules", "build", "dist", "venv"].includes(name)
    )
      continue;
    const child = path + "/" + name;
    if (entry.isDirectory()) results.push(...skill(root, child, upload));
    else results.push(capture(root, child, upload));
  }
  return results;
}

export function listSkills(root: string) {
  const paths: string[] = [];
  for (const folder of groups.find((g) => g.name === "Skills")?.files ?? []) {
    const base = checked(root, folder);
    if (!stat(base)?.isDirectory()) continue;
    for (const e of readdirSync(base, { withFileTypes: true })) {
      if (
        e.isDirectory() &&
        safeName(e.name) &&
        !e.name.startsWith(".") &&
        stat(join(base, e.name, "SKILL.md"))?.isFile()
      )
        paths.push(folder + "/" + e.name);
    }
  }
  return paths.sort();
}

export function scan(
  root: string,
  upload: boolean,
  selected = groups,
  skills?: string[],
): Plan {
  const plan: Plan = { items: [], links: [], skipped: [] };
  function add(path: string) {
    try {
      plan.items.push(capture(root, path, upload));
    } catch {
      plan.skipped.push(path);
    }
  }
  for (const group of selected) {
    if (group.name === "Skills") {
      for (const path of skills ?? listSkills(root)) {
        try {
          const entries = skill(root, path, upload);
          const name = path.split("/").at(-1);
          const alias = ".codex/skills/" + name;
          if (path.startsWith(".agents/skills/")) {
            const pointer = checked(root, alias + ".link");
            if (upload) {
              const link = join(root, alias);
              if (
                stat(link)?.isSymbolicLink() &&
                resolve(dirname(link), readlinkSync(link)) === join(root, path)
              )
                entries.push({
                  path: alias + ".link",
                  text: "",
                  executable: false,
                  masked: 0,
                });
            } else if (stat(pointer)?.isFile())
              plan.links.push({ alias, target: path });
          }
          plan.items.push(...entries);
        } catch {
          plan.skipped.push(path);
        }
      }
      continue;
    }
    for (const path of group.files) {
      try {
        const p = checked(root, path);
        const meta = stat(p);
        if (!meta) continue;
        if (
          meta.isDirectory() &&
          /\/(agents|harness|themes|snippets)$/.test(path)
        ) {
          const ext = path.startsWith(".config/zed/")
            ? ".json"
            : path === ".codex/agents"
              ? ".toml"
              : ".md";
          for (const name of readdirSync(p).sort())
            if (safeName(name) && !name.startsWith(".") && name.endsWith(ext))
              add(path + "/" + name);
        } else add(path);
      } catch {
        plan.skipped.push(path);
      }
    }
  }
  if (!upload && plan.items.some((item) => item.path === ".agents/AGENTS.md"))
    for (const alias of [
      ".codex/AGENTS.md",
      ".config/opencode/AGENTS.md",
      ".gemini/GEMINI.md",
    ])
      plan.links.push({ alias, target: ".agents/AGENTS.md" });
  return plan;
}

type Change = Item & { before: string | null };
export function changes(plan: Plan, dest: string, mode: Mode) {
  const files: Change[] = [];
  for (const item of plan.items) {
    const target = checked(dest, item.path);
    const meta = stat(target);
    if (meta && mode === "setup") continue;
    if (meta && !meta.isFile())
      throw Error("Destination is not a file: " + item.path);
    const before = meta ? decoder.decode(readFileSync(target)) : null;
    const text =
      mode === "publish"
        ? item.text
        : restore(item.path, item.text, dest, before ?? "");
    if (before !== text || (meta && !!(meta.mode & 0o100) !== item.executable))
      files.push({ ...item, text, before });
  }
  const links = plan.links.filter(({ alias }) => !stat(join(dest, alias)));
  return { files, links };
}

export function write(root: string, item: Item, replace = false) {
  const target = checked(root, item.path);
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  const tmp = mkdtempSync(join(dirname(target), ".lomo-"));
  try {
    const file = join(tmp, "file");
    writeFileSync(file, item.text, {
      mode: item.executable ? 0o700 : 0o600,
      flag: "wx",
    });
    if (replace) renameSync(file, target);
    else linkSync(file, target);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

export function apply(
  dest: string,
  mode: Mode,
  plan: ReturnType<typeof changes>,
) {
  const { files, links } = plan;
  for (const { path, before } of files) {
    const p = checked(dest, path);
    if ((stat(p) ? readFileSync(p, "utf8") : null) !== before)
      throw Error("Changed after review: " + path);
  }
  const overwrite = files.filter((f) => f.before !== null);
  if (mode !== "publish" && overwrite.length) {
    const folder = checked(dest, ".lomo/backups");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const backup = mkdtempSync(
      join(folder, new Date().toISOString().replaceAll(":", "-") + "-"),
    );
    process.stdout.write("Backup: " + backup + "\n");
    for (const file of overwrite) {
      const copy = join(backup, file.path);
      mkdirSync(dirname(copy), { recursive: true, mode: 0o700 });
      copyFileSync(join(dest, file.path), copy);
    }
  }
  for (const f of files) write(dest, f, f.before !== null);
  for (const { alias, target } of links) {
    const p = checked(dest, alias);
    mkdirSync(dirname(p), { recursive: true, mode: 0o700 });
    symlinkSync(checked(dest, target), p);
  }
}
