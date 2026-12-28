import { capture, type Report } from "./command";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { output, prompt, Quit } from "./ui";
import { checked, maxFileBytes, write, type Item } from "./snapshot";
import { dirname } from "node:path";

function validRepo(repo: unknown): repo is string {
  return (
    typeof repo === "string" &&
    /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[\w.-]{1,100}$/i.test(repo) &&
    !repo.endsWith("/..") &&
    !repo.endsWith("/.")
  );
}

export async function selectRepo(
  home: string,
  override?: string,
  change = false,
) {
  if (override !== undefined) {
    if (!validRepo(override)) throw Error("Use --repo owner/name.");
    return override;
  }
  const path = ".lomo/config.json";
  const file = checked(home, path);
  if (!change && existsSync(file)) {
    const text = readFileSync(file, "utf8");
    let repo: unknown;
    try {
      repo = JSON.parse(text)?.repo;
    } catch {
      // Keep malformed settings intact until the user explicitly resets them.
    }
    if (!validRepo(repo))
      throw Error(
        "Invalid ~/.lomo/config.json. Run lomo repo to choose again.",
      );
    return repo;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw Error("Run lomo in a terminal first or pass --repo owner/name.");
  let note: string | undefined;
  for (;;) {
    const repo = (
      await prompt("GitHub repository", {
        title: change ? "Change repository" : "Connect GitHub",
        lines: ["Private repository for Setup and Sync · owner/name"],
        note,
        actions: "Enter save   Esc cancel",
      })
    ).trim();
    if (!repo) throw new Quit();
    if (!validRepo(repo)) {
      note = "Use owner/name, for example octocat/settings.";
      continue;
    }
    write(
      home,
      {
        path,
        text: JSON.stringify({ repo }, null, 2) + "\n",
        masked: 0,
        executable: false,
      },
      change,
    );
    if (change) output("Saved " + repo + " in ~/.lomo/config.json");
    return repo;
  }
}

type Head = {
  id: string;
  visibility: string;
  nameWithOwner: string;
  defaultBranchRef: {
    name: string;
    target: { oid: string; tree: { oid: string } };
  } | null;
};
type Entry = {
  path: string;
  mode: string;
  type: string;
  sha: string;
  size: number;
};
const isOid = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const mode = (file: Item) => (file.executable ? "100755" : "100644");
function blobId(text: string) {
  return createHash("sha1")
    .update("blob " + Buffer.byteLength(text) + "\0")
    .update(text)
    .digest("hex");
}

const headQuery = `query Head($owner:String!, $name:String!) {
  repository(owner:$owner, name:$name) {
    id nameWithOwner visibility
    defaultBranchRef { name target { ... on Commit { oid tree { oid } } } }
  }
}`;
const updateRefs = `mutation Publish($input:UpdateRefsInput!) {
  updateRefs(input:$input) { clientMutationId }
}`;

// The response can contain private file contents. Only report the operation and safe hints.
function failure(step: string, detail: string) {
  const hint = /rate limit/i.test(detail)
    ? "GitHub rate limit reached. Try again later."
    : /GH013|GH006|protected branch|push protection|repository rule/i.test(
          detail,
        )
      ? "Check repository rules and review the snapshot for secrets."
      : /HTTP (401|403|404)|permission|not accessible|bad credentials|auth login/i.test(
            detail,
          )
        ? "Check gh auth status and repository permissions."
        : step === "Publish snapshot"
          ? "Check the latest branch and tag on GitHub before retrying."
          : "Check your connection and GitHub access.";
  return Error(step + " failed.\n  " + hint);
}

export async function openSnapshot(
  work: string,
  repo: string,
  report?: Report,
) {
  if (!validRepo(repo)) throw Error("Use --repo owner/name.");
  if (!Bun.which("gh"))
    throw Error(
      "Missing gh on PATH. Install GitHub CLI and run gh auth login.",
    );
  const [owner, name] = repo.split("/");
  const base = "repos/" + repo;
  const url = "https://github.com/" + repo;

  async function api<T>(
    step: string,
    endpoint: string,
    body?: object,
  ): Promise<T> {
    const { status, stdout, stderr } = await capture(
      "gh",
      [
        "api",
        endpoint,
        "--hostname",
        "github.com",
        ...(body ? ["--method", "POST", "--input", "-"] : []),
      ],
      work,
      {
        ...process.env,
        GH_HOST: "github.com",
        GH_PROMPT_DISABLED: "1",
        GH_DEBUG: "",
      },
      body ? JSON.stringify(body) : undefined,
    );
    if (status !== 0) throw failure(step, stderr + "\n" + stdout);
    let result;
    try {
      result = JSON.parse(stdout);
    } catch {
      throw Error(step + " failed. Invalid GitHub response.");
    }
    if (!result || result.errors?.length) throw failure(step, stdout);
    return result;
  }
  async function head() {
    const result = await api<{ data: { repository: Head } }>(
      "Read repository",
      "graphql",
      { query: headQuery, variables: { owner, name } },
    );
    const item = result.data?.repository;
    if (
      typeof item?.id !== "string" ||
      !item.id ||
      item.visibility !== "PRIVATE" ||
      typeof item.nameWithOwner !== "string" ||
      item.nameWithOwner.toLowerCase() !== repo.toLowerCase()
    )
      throw Error("Expected the selected private GitHub repository. Stopped.");
    const ref = item.defaultBranchRef;
    if (!ref)
      throw Error(
        "No default branch. Add a README to the private repository first.",
      );
    if (
      typeof ref.name !== "string" ||
      !ref.name ||
      !isOid(ref.target?.oid) ||
      !isOid(ref.target.tree?.oid)
    )
      throw Error("Cannot read the default branch.");
    return {
      id: item.id,
      branch: ref.name,
      commit: ref.target.oid,
      tree: ref.target.tree.oid,
    };
  }
  report?.(0, 2, "Checking repository access");
  const initial = await head();
  report?.(1, 2, "Reading the file list");
  const listing = await api<{ sha: string; truncated: boolean; tree: Entry[] }>(
    "Read snapshot",
    base + "/git/trees/" + initial.tree + "?recursive=1",
  );
  if (
    listing.sha !== initial.tree ||
    listing.truncated !== false ||
    !Array.isArray(listing.tree)
  )
    throw Error("Incomplete GitHub file list. Stopped.");
  const files = new Map<string, Entry>();
  const dirs = new Set<string>();
  let workflow = false;
  for (const entry of listing.tree) {
    if (typeof entry?.path !== "string")
      throw Error("Invalid GitHub file list.");
    if (
      entry.path === ".github/workflows/snapshot.yml" &&
      entry.type === "blob"
    )
      workflow = true;
    if (entry.path !== "snapshot" && !entry.path.startsWith("snapshot/"))
      continue;
    if (entry.type === "tree") {
      dirs.add(entry.path);
      continue;
    }
    if (
      entry.path === "snapshot" ||
      entry.type !== "blob" ||
      !["100644", "100755"].includes(entry.mode) ||
      !isOid(entry.sha) ||
      !Number.isSafeInteger(entry.size) ||
      entry.size < 0 ||
      entry.size > maxFileBytes
    )
      throw Error("Unsupported file or link in the remote snapshot.");
    checked(work, entry.path);
    files.set(entry.path, entry);
  }

  // Compare Git blob IDs locally. Upload previews need no remote file bodies.
  function compare(items: Item[]) {
    const changed = [];
    for (const item of items) {
      const path = "snapshot/" + item.path;
      checked(work, path);
      if (dirs.has(path))
        throw Error("Destination is a directory: " + item.path);
      for (
        let parent = dirname(path);
        parent !== ".";
        parent = dirname(parent)
      ) {
        if (files.has(parent))
          throw Error("A file blocks the destination: " + item.path);
      }
      if (Buffer.byteLength(item.text) > maxFileBytes)
        throw Error("Snapshot file is too large: " + item.path);
      const old = files.get(path);
      if (old?.mode === mode(item) && old.sha === blobId(item.text)) continue;
      changed.push({ ...item, before: old?.sha ?? null });
    }
    return { files: changed, links: [] };
  }

  async function download(folder: string, report?: Report) {
    const entries = [...files.values()];
    report?.(0, entries.length);
    for (let start = 0; start < entries.length;) {
      // Bound both GraphQL query size and the amount of text in a single response.
      const batch: Entry[] = [];
      let bytes = 0;
      while (
        start < entries.length &&
        batch.length < 80 &&
        (!batch.length || bytes + entries[start].size <= 1_000_000)
      ) {
        const file = entries[start++];
        bytes += file.size;
        batch.push(file);
      }
      const fields = batch
        .map(
          (file, i) =>
            `f${i}:object(oid:"${file.sha}"){... on Blob{text isTruncated}}`,
        )
        .join("\n");
      const result = await api<{
        data: {
          node: Record<string, { text: string | null; isTruncated: boolean }>;
        };
      }>("Download settings", "graphql", {
        query: `query Files($id:ID!){node(id:$id){... on Repository{${fields}}}}`,
        variables: { id: initial.id },
      });
      for (const [i, file] of batch.entries()) {
        const blob = result.data?.node?.["f" + i];
        let text = blob?.text;
        if (
          blob?.isTruncated ||
          typeof text !== "string" ||
          blobId(text) !== file.sha
        ) {
          const raw = await api<{ encoding: string; content: string }>(
            "Download file",
            base + "/git/blobs/" + file.sha,
          );
          if (raw.encoding !== "base64" || typeof raw.content !== "string")
            throw Error("Invalid GitHub file.");
          text = Buffer.from(raw.content, "base64").toString("utf8");
          if (blobId(text) !== file.sha)
            throw Error("GitHub file contents could not be verified.");
        }
        write(folder, {
          path: file.path.slice("snapshot/".length),
          text,
          executable: file.mode === "100755",
          masked: 0,
        });
      }
      report?.(start, entries.length);
    }
  }

  async function publish(changes: Item[], report?: Report) {
    if (!changes.length) throw Error("Nothing to publish.");
    const steps = workflow ? 4 : 5;
    report?.(0, steps, "Checking the reviewed version");
    const current = await head();
    if (
      current.id !== initial.id ||
      current.branch !== initial.branch ||
      current.commit !== initial.commit ||
      current.tree !== initial.tree
    )
      throw Error(
        "Repository changed during review. Restart Sync to review the latest version.",
      );
    const tag = "snapshot-" + new Date().toISOString().replace(/[-:.]/g, "");
    report?.(
      1,
      steps,
      changes.length === 1
        ? "Uploading 1 file"
        : "Uploading " + changes.length + " files",
    );
    const tree = await api<{ sha: string }>(
      "Upload reviewed files",
      base + "/git/trees",
      {
        base_tree: initial.tree,
        tree: changes.map((file) => ({
          path: "snapshot/" + file.path,
          mode: mode(file),
          type: "blob",
          content: file.text,
        })),
      },
    );
    if (!isOid(tree.sha) || tree.sha === initial.tree)
      throw Error("No new snapshot tree was created.");
    const identity = { name: "Lomo", email: "lomo@localhost.invalid" };
    report?.(2, steps, "Creating the snapshot");
    const commit = await api<{ sha: string }>(
      "Create snapshot",
      base + "/git/commits",
      {
        tree: tree.sha,
        parents: [initial.commit],
        message: "Snapshot " + tag,
        author: identity,
        committer: identity,
      },
    );
    if (!isOid(commit.sha)) throw Error("Invalid GitHub commit.");
    // Both references must still match the reviewed state, including a new tag.
    report?.(3, steps, "Updating the branch and tag");
    const published = await api<{
      data: { updateRefs: { clientMutationId: string } };
    }>("Publish snapshot", "graphql", {
      query: updateRefs,
      variables: {
        input: {
          repositoryId: initial.id,
          clientMutationId: tag,
          refUpdates: [
            {
              name: "refs/heads/" + initial.branch,
              beforeOid: initial.commit,
              afterOid: commit.sha,
            },
            {
              name: "refs/tags/" + tag,
              beforeOid: "0".repeat(40),
              afterOid: commit.sha,
            },
          ],
        },
      },
    });
    if (published.data?.updateRefs?.clientMutationId !== tag)
      throw failure("Publish snapshot", "");
    if (workflow)
      return { tag, release: url + "/actions/workflows/snapshot.yml" };
    report?.(4, steps, "Creating the release");
    try {
      const release = await api<{ tag_name: string }>(
        "Create release",
        base + "/releases",
        {
          tag_name: tag,
          target_commitish: commit.sha,
          name: tag,
          body: "Private configuration snapshot.",
        },
      );
      if (release.tag_name !== tag) throw Error("Invalid release.");
      return { tag, release: url + "/releases/tag/" + tag };
    } catch {
      throw Error(
        "Snapshot saved. Retry the release with gh release create " +
          tag +
          " --repo " +
          repo +
          " --verify-tag --notes Snapshot",
      );
    }
  }
  return {
    repo,
    revision: initial.commit.slice(0, 7),
    compare,
    download,
    publish,
  };
}
