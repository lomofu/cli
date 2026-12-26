import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";

test("main starts at 1.0.0, advances past queued releases and reuses a push on retry", () => {
  const release = (input: string) =>
    execFileSync("bash", [".github/release-version.sh", "1.0.0"], {
      input,
      encoding: "utf8",
      env: { ...process.env, GITHUB_SHA: "push" },
    });

  expect(release("")).toStartWith("TAG=v1.0.0\n");
  const tags = "v1.0.10 a b\nv1.0.9 c d\nv1.0.11-rc.1 e f\n";
  expect(release(tags)).toBe("TAG=v1.0.11\nRELEASE_SHA=\nPREVIOUS_TAG=v1.0.10\n");
  expect(release(tags + "v1.0.8 published push\n")).toBe(
    "TAG=v1.0.8\nRELEASE_SHA=published\n",
  );
});
