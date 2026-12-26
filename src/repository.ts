import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { output, prompt, Quit } from "./ui";
import { checked, write } from "./snapshot";

function run(tool: string, args: string[], cwd: string) {
  try {
    return execFileSync(tool, args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        GH_HOST: "github.com",
        GH_PROMPT_DISABLED: "1",
        GIT_TERMINAL_PROMPT: "0",
      },
    }).trim();
  } catch {
    throw Error(
      tool === "gh"
        ? "GitHub access failed. Check gh auth status, the repository name and permissions. Sign in with gh auth login on a new Mac."
        : "Git operation failed. Check remote access, local permissions and connectivity.",
    );
  }
}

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
  output("JARVIS  ›  Setup and Sync will use this private GitHub repository.");
  for (;;) {
    const repo = (
      await prompt("GitHub repository (owner/name) · Enter to cancel:")
    ).trim();
    if (!repo) throw new Quit();
    if (!validRepo(repo)) {
      output(
        "Enter an owner and repository name, for example octocat/settings.",
      );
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
    output("Saved " + repo + " in ~/.lomo/config.json");
    return repo;
  }
}

export function checkout(work: string, repo: string) {
  for (const bin of ["git", "gh"]) {
    if (!Bun.which(bin))
      throw Error(
        "Missing " +
          bin +
          " on PATH. Install Git and GitHub CLI, then run gh auth login.",
      );
  }
  const gh = (...args: string[]) => run("gh", args, work);
  const url = "https://github.com/" + repo;
  function checkPrivate() {
    const name = gh(
      "repo",
      "view",
      url,
      "--json",
      "visibility,nameWithOwner",
      "--jq",
      'select(.visibility == "PRIVATE") | .nameWithOwner',
    );
    if (name.toLowerCase() !== repo.toLowerCase())
      throw Error("Expected a private GitHub repository. Stopped.");
  }
  checkPrivate();
  const path = join(work, "repo");
  const git = (...args: string[]) =>
    run(
      "git",
      [
        "-c",
        "credential.helper=",
        "-c",
        "credential.https://github.com.helper=!gh auth git-credential",
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "core.attributesFile=/dev/null",
        ...args,
      ],
      path,
    );
  run(
    "git",
    [
      "-c",
      "credential.helper=",
      "-c",
      "credential.https://github.com.helper=!gh auth git-credential",
      "-c",
      "core.hooksPath=/dev/null",
      "clone",
      "--quiet",
      "--depth=1",
      "--single-branch",
      url + ".git",
      path,
    ],
    work,
  );
  if (git("remote", "get-url", "--push", "origin") !== url + ".git")
    throw Error("Unexpected remote URL.");
  const branch = git("branch", "--show-current");
  let revision = "empty";
  try {
    revision = git("rev-parse", "--short", "HEAD");
  } catch {
    if (git("branch", "--list")) throw Error("Missing HEAD.");
  }
  function publish() {
    checkPrivate();
    const tag = "snapshot-" + new Date().toISOString().replace(/[-:.]/g, "");
    git("add", "-f", "--", "snapshot");
    git(
      "-c",
      "user.name=Lomo",
      "-c",
      "user.email=lomo@localhost.invalid",
      "commit",
      "-qm",
      "Snapshot " + tag,
    );
    git("tag", tag);
    git(
      "push",
      "--atomic",
      "origin",
      "HEAD:refs/heads/" + branch,
      "refs/tags/" + tag,
    );
    output("Pushed " + tag + ".");
    if (existsSync(join(path, ".github/workflows/snapshot.yml"))) {
      output(
        "GitHub Actions handles the release. Check " +
          url +
          "/actions/workflows/snapshot.yml",
      );
      return tag;
    }
    try {
      output(
        gh(
          "release",
          "create",
          tag,
          "--repo",
          url,
          "--verify-tag",
          "--title",
          tag,
          "--notes",
          "Private configuration snapshot.",
        ),
      );
    } catch {
      throw Error(
        "Snapshot pushed. Retry the release with gh release create " +
          tag +
          " --repo " +
          repo +
          " --verify-tag --notes Snapshot",
      );
    }
    return tag;
  }
  return { repo, revision, publish, path };
}
