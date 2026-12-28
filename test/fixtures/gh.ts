import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const [command, endpoint, ...args] = process.argv.slice(2);
assert.equal(command, "api");
const body = args.includes("--input")
  ? JSON.parse(await Bun.stdin.text())
  : undefined;
assert.deepEqual(args, [
  "--hostname",
  "github.com",
  ...(body ? ["--method", "POST", "--input", "-"] : []),
]);
const fault = process.env.FAULT;
const head = "a".repeat(40);
const tree = "b".repeat(40);
const base = "repos/demo/settings";
const text = "sample\n";
const blob = createHash("sha1")
  .update("blob 7\0" + text)
  .digest("hex");
const operation = body?.query?.split("(")[0] || endpoint;
appendFileSync("calls", JSON.stringify({ operation, body }) + "\n");
function respond(value: unknown) {
  process.stdout.write(JSON.stringify(value));
}
switch (operation) {
  case "query Head": {
    const second = existsSync("seen");
    writeFileSync("seen", "");
    assert.deepEqual(body.variables, { owner: "demo", name: "settings" });
    respond({
      data: {
        repository: {
          nameWithOwner: "demo/settings",
          id: second && fault === "replaced" ? "other" : "repo-id",
          visibility: fault === "public" ? "PUBLIC" : "PRIVATE",
          defaultBranchRef:
            fault === "empty"
              ? null
              : {
                  name: "config/main",
                  target: {
                    oid: second && fault === "moved" ? "e".repeat(40) : head,
                    tree: { oid: tree },
                  },
                },
        },
      },
    });
    break;
  }
  case base + "/git/trees/" + tree + "?recursive=1":
    respond({
      sha: tree,
      truncated: fault === "partial",
      tree: [
        {
          path:
            fault === "escape"
              ? "snapshot/../bad"
              : fault === "parent"
                ? "snapshot/.agents"
                : "snapshot/.zshrc",
          type: "blob",
          mode: fault === "link" ? "120000" : "100755",
          sha: blob,
          size: 7,
        },
        { path: "README.md", type: "blob" },
        ...(["workflow", "moved", "replaced"].includes(fault ?? "")
          ? [{ path: ".github/workflows/snapshot.yml", type: "blob" }]
          : []),
      ],
    });
    break;
  case "query Files":
    assert.ok(body.query.includes('object(oid:"' + blob + '")'));
    respond({
      data: {
        node: {
          f0: { text, isTruncated: fault === "corrupt" || fault === "large" },
        },
      },
    });
    break;
  case base + "/git/blobs/" + blob:
    respond({
      encoding: "base64",
      content: Buffer.from(fault === "corrupt" ? "bad" : text).toString(
        "base64",
      ),
    });
    break;
  case base + "/git/trees":
    if (fault === "denied") {
      console.error("private-fixture HTTP 403");
      process.exit(1);
    }
    respond({ sha: "c".repeat(40) });
    break;
  case base + "/git/commits":
    respond({ sha: "d".repeat(40) });
    break;
  case "mutation Publish":
    assert.ok(body.query.includes("updateRefs(input:$input)"));
    if (fault === "race")
      respond({
        data: { updateRefs: null },
        errors: [{ message: "private-fixture stale ref" }],
      });
    else
      respond({
        data: {
          updateRefs: {
            clientMutationId: body.variables.input.clientMutationId,
          },
        },
      });
    break;
  case base + "/releases":
    if (fault === "release") process.exit(1);
    respond({ tag_name: body.tag_name });
    break;
  default:
    process.exit(2);
}
