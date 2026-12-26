import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { listSkills } from "./snapshot";

const printable = (s: string) => s.replace(/[\p{Cc}\p{Cf}]/gu, "?");

export function repositories(cwd: string) {
  const dirs = [
    cwd,
    ...readdirSync(cwd, { withFileTypes: true })
      .filter((x) => x.isDirectory() && !x.name.startsWith("."))
      .map((x) => join(cwd, x.name))
      .sort(),
  ].filter((dir) => existsSync(join(dir, ".git")));
  if (!dirs.length)
    return "No repositories here. Run lomo repos in a checkout or its parent folder.";
  return dirs
    .map((dir) => {
      const name = printable(basename(dir)).padEnd(22);
      try {
        const lines = execFileSync(
          "git",
          [
            "--no-optional-locks",
            "-c",
            "core.fsmonitor=false",
            "status",
            "--porcelain=v2",
            "--branch",
            "--ignore-submodules=all",
          ],
          { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
        ).split("\n");
        const branch =
          lines.find((l) => l.startsWith("# branch.head "))?.slice(14) ??
          "unknown";
        const count = lines.filter((l) => l && !l.startsWith("#")).length;
        return (
          name +
          "  " +
          printable(branch).padEnd(20) +
          "  " +
          (count ? count + " pending" : "clean")
        );
      } catch {
        return name + "  Git status unavailable";
      }
    })
    .join("\n");
}

export function doctor(home: string) {
  return [
    "git",
    "gh",
    "brew",
    "vfox",
    "bun",
    "node",
    "pnpm",
    "go",
    "python3",
    "uv",
    "java",
    "zed",
  ]
    .map((tool) => {
      const path = Bun.which(tool);
      return (
        tool.padEnd(11) +
        (path ? printable(path.replace(home + "/", "~/")) : "not on PATH")
      );
    })
    .join("\n");
}

export function skills(home: string, query = "") {
  const paths = listSkills(home).filter((p) =>
    p.split("/")[2].toLowerCase().includes(query.toLowerCase()),
  );
  if (!paths.length) return "No matching skills found.";
  return paths.map((p) => p.split("/")[2].padEnd(36) + "  ~/" + p).join("\n");
}
