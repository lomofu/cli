import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";
import { digest, upgrade } from "../src/upgrade";

test("main starts at 1.0.0, advances past queued releases and reuses a push on retry", () => {
  const release = (input: string) =>
    execFileSync("bash", [".github/release-version.sh", "1.0.0"], {
      input,
      encoding: "utf8",
      env: { ...process.env, GITHUB_SHA: "push" },
    });

  expect(release("")).toStartWith("TAG=v1.0.0\n");
  const tags = "v1.0.10 a b\nv1.0.9 c d\nv1.0.11-rc.1 e f\n";
  expect(release(tags)).toBe(
    "TAG=v1.0.11\nRELEASE_SHA=\nPREVIOUS_TAG=v1.0.10\n",
  );
  expect(release(tags + "v1.0.8 published push\n")).toBe(
    "TAG=v1.0.8\nRELEASE_SHA=published\n",
  );
});

test("upgrade skips current and older releases and preserves the installed file on failure", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lomo-upgrade-test-"));
  const file = join(dir, "lomo");
  try {
    writeFileSync(file, "installed", { mode: 0o755 });
    const installer = readFileSync("install.sh", "utf8");
    const release = (tag: string) =>
      installer.replace(/^  version=.+$/m, "  version=" + tag);
    for (const tag of [version, "0.0.1"])
      expect(await upgrade(file, async () => release(tag))).toContain(
        "Already up to date",
      );
    await expect(upgrade(file, async () => "bad response")).rejects.toThrow(
      "metadata",
    );

    const latest = release("999.0.0");
    await expect(upgrade(file, async () => latest)).rejects.toThrow(
      "Unrecognized",
    );
    const current = release(version).replace(
      /current=[a-f0-9]{64}/g,
      "current=" + digest(file),
    );
    const paths: string[] = [];
    await expect(
      upgrade(file, async (path, output) => {
        paths.push(path);
        if (output) writeFileSync(output, "corrupt download");
        return path === "latest/download/install.sh" ? latest : current;
      }),
    ).rejects.toThrow("archive checksum mismatch");
    expect(paths).toEqual([
      "latest/download/install.sh",
      `download/v${version}/install.sh`,
      `download/v999.0.0/lomo-999.0.0-darwin-${process.arch}.tar.gz`,
    ]);
    expect(readdirSync(dir)).toEqual(["lomo"]);
    expect(readFileSync(file, "utf8")).toBe("installed");
    rmSync(file);
    symlinkSync("other", file);
    await expect(upgrade(file, async () => latest)).rejects.toThrow(
      "installed Lomo",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
