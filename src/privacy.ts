import { parse as parseToml, stringify as toml } from "smol-toml";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  applyEdits,
  modify,
  parse as parseJson,
  type ParseError,
} from "jsonc-parser";

const LOCAL = "__LOMO_LOCAL__";
const HOME = "__LOMO_HOME__";
const sensitive =
  /password|passphrase|passwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|token|authorization|cookie|credential|extraheader|auth[_-]?key|(?:^|_)pat$/i;
const possibleSecret =
  /-----BEGIN [^-]*PRIVATE KEY|(?:gh[pousr]_|github_pat_|sk-|AKIA|ASIA|AIza|xox[baprs]-|glpat-|npm_)[\w-]{12,}|:\/\/[^/\s]+@|Bearer\s+[\w.-]{8,}|[?&](?:key|token|signature|sig|access_token)=.|\beyJ[\w-]{12,}\.[\w-]+\.[\w-]+|(?:token|password|secret|api[_-]?key|authorization|cookie)["' ]*[:=]\s*["']?[^\s"',}]+/i;
const assignment = /^(\s*(?:export\s+)?([\w.-]+)\s*=\s*)(.*)$/;
const excluded = [
  "projects",
  "apps",
  "hooks",
  "history",
  "notify",
  "shell_environment_policy",
  "tui",
  "marketplaces",
  "skills",
];

function table(v: unknown): v is Record<string, unknown> {
  return (
    !!v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)
  );
}

function parse(text: string, codex: boolean) {
  const errors: ParseError[] = [];
  const data: unknown = codex
    ? parseToml(text)
    : parseJson(text, errors, { allowTrailingComma: true });
  if (errors.length || !table(data)) throw Error("Invalid settings");
  return data;
}

export function withExtensions(text: string, ids: string[]) {
  const key = "auto_install_extensions";
  const existing = parse(text, false)[key];
  if (existing !== undefined && !table(existing))
    throw Error("Invalid extension preferences");
  const added = ids.filter(
    (id) => !table(existing) || !Object.hasOwn(existing, id),
  );
  if (!added.length) return text;
  const formattingOptions = { insertSpaces: true, tabSize: 2 };
  if (!existing) {
    return applyEdits(
      text,
      modify(text, [key], Object.fromEntries(added.map((id) => [id, true])), {
        formattingOptions,
      }),
    );
  }
  for (const id of added)
    text = applyEdits(
      text,
      modify(text, [key, id], true, { formattingOptions }),
    );
  return text;
}

function settings(text: string, codex: boolean, local?: string) {
  const data = parse(text, codex);
  const old = local ? parse(local, codex) : {};
  function deviceKeys(
    entry: Record<string, unknown>,
    previous: unknown,
    keys: string[],
  ) {
    for (const key of keys) {
      delete entry[key];
      if (table(previous) && Object.hasOwn(previous, key))
        entry[key] = previous[key];
    }
  }
  if (codex) {
    deviceKeys(data, old, excluded);
    if (table(data.desktop))
      deviceKeys(data.desktop, old.desktop, ["selected-avatar-id"]);
  }
  const field = codex ? "mcp_servers" : "mcpServers";
  const servers = data[field];
  const prior = old[field];
  if (table(servers)) {
    if (codex) deviceKeys(servers, prior, ["node_repl"]);
    for (const [name, server] of Object.entries(servers)) {
      if (name === "node_repl" && codex) continue;
      if (!table(server)) throw Error("Invalid MCP entry");
      const existing = table(prior) ? prior[name] : undefined;
      for (const key of ["env", "headers", "http_headers"]) {
        const values = server[key];
        if (!table(values)) continue;
        const original = table(existing) ? existing[key] : undefined;
        for (const prop of Object.keys(values)) {
          if (local === undefined) values[prop] = LOCAL;
          else if (table(original) && Object.hasOwn(original, prop))
            values[prop] = original[prop];
          else delete values[prop];
        }
      }
      if (
        Array.isArray(server.args) &&
        server.args.some((a) => typeof a === "string" && sensitive.test(a))
      ) {
        throw Error("Sensitive MCP arguments");
      }
    }
  }
  return codex ? toml(data) : JSON.stringify(data, null, 2) + "\n";
}

function assignments(text: string, git: boolean, local?: string) {
  const previous = new Map<string, string>();
  function transform(input: string, collect: boolean) {
    let section = "";
    return input
      .split("\n")
      .map((line) => {
        if (git && line.trim().startsWith("["))
          section = line.trim().toLowerCase();
        const match = assignment.exec(line);
        if (!match) return line;
        const [, prefix, key, value] = match;
        const id = section + "\n" + key;
        if (collect) {
          previous.set(id, line);
          return line;
        }
        if (local !== undefined)
          return value === '"' + LOCAL + '"' ? (previous.get(id) ?? "") : line;
        if (
          sensitive.test(key) ||
          possibleSecret.test(value) ||
          (git &&
            section === "[user]" &&
            /^(name|email|signingkey)$/i.test(key))
        ) {
          if (
            value.endsWith("\\") ||
            (value.match(/"/g)?.length ?? 0) % 2 ||
            (value.match(/'/g)?.length ?? 0) % 2
          )
            throw Error("Multiline sensitive assignment");
          return prefix + '"' + LOCAL + '"';
        }
        return line;
      })
      .join("\n");
  }
  if (local) transform(local, true);
  return transform(text, false);
}

function convert(path: string, text: string, local?: string) {
  if (path === ".codex/config.toml" || path === ".agents/mcp.json")
    return settings(text, path.endsWith(".toml"), local);
  if ([".gitconfig", ".zshrc", ".zprofile", ".zshenv"].includes(path))
    return assignments(text, path === ".gitconfig", local);
  return text;
}

export function sanitize(path: string, input: string, home: string) {
  if (input.includes("\0") || input.includes(LOCAL) || input.includes(HOME))
    throw Error("Reserved bytes");
  const text = convert(path, input).replaceAll(home + "/", HOME + "/");
  const scan = text
    .split("\n")
    .filter((line) => !line.includes(LOCAL))
    .join("\n");
  if (
    possibleSecret.test(scan) ||
    /\/Users\/[^/\s]+\/|\/home\/[^/\s]+\/|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(
      scan,
    )
  )
    throw Error("Possible secret or personal identifier");
  return { text, masked: text.split(LOCAL).length - 1 };
}

export function restore(
  path: string,
  input: string,
  home: string,
  local: string,
) {
  const text = convert(path, input.replaceAll(HOME, home), local);
  if (path !== ".config/zed/settings.json") return text;
  const keys = ["lsp", "jdtls", "settings", "java_home"];
  const jdk = keys.reduce<unknown>(
    (value, key) => (table(value) ? value[key] : undefined),
    parse(text, false),
  );
  const roots = [".vfox", ".version-fox"].map((folder) => join(home, folder));
  if (
    typeof jdk !== "string" ||
    !roots.some(
      (root) =>
        jdk.startsWith(root + "/cache/java/") || jdk === root + "/sdks/java",
    ) ||
    existsSync(join(jdk, "bin/java"))
  )
    return text;
  const active = roots
    .map((root) => join(root, "sdks/java"))
    .find((dir) => existsSync(join(dir, "bin/java")));
  return active ? applyEdits(text, modify(text, keys, active, {})) : text;
}
