import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { version } from "../package.json";
import { capture, type Report } from "./command";

export const digest = (file: string) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

// Read only the checksums written by installer.ts. Never run downloaded shell code.
export const installerBlock =
  /arch=(arm64|x64)\n      previous=([a-f0-9]{64})\n      current=([a-f0-9]{64})\n      digest=([a-f0-9]{64})(?= ;;)/g;

function release(text: string) {
  const tag = /^  version=(\d+\.\d+\.\d+)$/m.exec(text)?.[1];
  const pins = [...text.matchAll(installerBlock)].find(
    ([, arch]) => arch === process.arch,
  );
  if (!tag || !pins) throw Error("Invalid Lomo release metadata.");
  const [, arch, previous, current, archive] = pins;
  return { tag, arch, previous, current, archive };
}

async function download(path: string, file?: string) {
  const result = await capture("/usr/bin/curl", [
    "-qfsSL",
    "--proto",
    "=https",
    "--proto-redir",
    "=https",
    "--retry",
    "2",
    "--connect-timeout",
    "15",
    "--max-time",
    "120",
    ...(file ? ["-o", file] : []),
    "https://github.com/lomofu/cli/releases/" + path,
  ]);
  if (result.status !== 0)
    throw Error(
      "Could not download the Lomo release. Check GitHub access and retry.",
    );
  return result.stdout;
}

export async function upgrade(file: string, get = download, report?: Report) {
  const installed = lstatSync(file);
  if (basename(file) !== "lomo" || !installed.isFile())
    throw Error("Run upgrade from an installed Lomo executable.");
  const next = release(await get("latest/download/install.sh"));
  if (Bun.semver.order(next.tag, version) <= 0)
    return "Already up to date. Lomo Fu v" + version;

  report?.(0, 3, "Checking the installed version");
  const before = digest(file);
  if (before !== next.previous) {
    const original = release(await get("download/v" + version + "/install.sh"));
    if (original.tag !== version || original.current !== before)
      throw Error(
        "Unrecognized Lomo build. The installed file was left untouched.",
      );
  }

  const work = mkdtempSync(join(dirname(file), ".lomo-upgrade-"));
  try {
    const archive = join(work, "lomo.tar.gz");
    const candidate = join(work, "lomo");
    report?.(1, 3, "Downloading v" + next.tag);
    await get(
      `download/v${next.tag}/lomo-${next.tag}-darwin-${next.arch}.tar.gz`,
      archive,
    );
    report?.(2, 3, "Verifying and installing v" + next.tag);
    if (digest(archive) !== next.archive)
      throw Error("Lomo archive checksum mismatch.");
    if (
      spawnSync("/usr/bin/tar", ["-xzf", archive, "lomo"], { cwd: work })
        .status !== 0 ||
      !lstatSync(candidate).isFile() ||
      digest(candidate) !== next.current ||
      spawnSync("/usr/bin/codesign", ["--verify", "--strict", candidate])
        .status !== 0
    )
      throw Error("Lomo executable or signature verification failed.");
    const check = spawnSync(candidate, ["--version"], { encoding: "utf8" });
    if (check.status !== 0 || check.stdout.trim() !== next.tag)
      throw Error(
        "The downloaded Lomo version did not pass its startup check.",
      );
    chmodSync(candidate, installed.mode & 0o777);
    if (!lstatSync(file).isFile() || digest(file) !== before)
      throw Error("Lomo changed during upgrade. Run lomo --version and retry.");
    renameSync(candidate, file);
    return `Upgraded Lomo Fu v${version} → v${next.tag}`;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
