// Release builds finalize the installer only after both signed binaries exist.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { version } from "./package.json";

const digest = (file: string) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const input = readFileSync("install.sh", "utf8");
// A queued push may still carry an older installer than the previous release.
const prior = process.argv[2] ? readFileSync(process.argv[2], "utf8") : input;
const block =
  /arch=(arm64|x64)\n      previous=([a-f0-9]{64})\n      current=([a-f0-9]{64})\n      digest=[a-f0-9]{64}/g;
// Rebuilding the same version must keep the previous version eligible for upgrade.
const rebuild = prior.includes("  version=" + version + "\n");
const previous = new Map(
  [...prior.matchAll(block)].map(([, arch, older, current]) => [
    arch,
    rebuild ? older : current,
  ]),
);
const targets = new Set<string>();
const script = input
  .replace(/^  version=\d+\.\d+\.\d+$/m, "  version=" + version)
  .replace(block, (_, arch: string) => {
    if (!previous.has(arch)) throw Error("Missing previous digest: " + arch);
    targets.add(arch);
    const archive = "dist/lomo-" + version + "-darwin-" + arch + ".tar.gz";
    const hash = digest(archive);
    if (!readFileSync(archive + ".sha256", "utf8").startsWith(hash + "  "))
      throw Error("Checksum mismatch: " + arch);
    const current = digest(
      arch === process.arch ? "dist/lomo" : "dist/" + arch + "/lomo",
    );
    return [
      "arch=" + arch,
      "previous=" + previous.get(arch),
      "current=" + current,
      "digest=" + hash,
    ].join("\n      ");
  });
if (targets.size !== 2 || !script.includes("  version=" + version + "\n"))
  throw Error("Installer template changed");
writeFileSync("dist/install.sh", script, { mode: 0o755 });
