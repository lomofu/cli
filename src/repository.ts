import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { output, prompt, Quit } from "./ui";
import { checked, write } from "./snapshot";

// Git output can contain credentials, private URLs and file contents.
function gitHint(command: string, detail: string) {
  if (/no space left on device|disk quota exceeded/i.test(detail))
    return "Free up disk space for the temporary checkout and retry.";
  if (/(?:tag .*already exists|would clobber existing tag)/i.test(detail))
    return "The snapshot tag already exists. Check the latest snapshot before retrying.";
  if (/non-fast-forward|fetch first|stale info/i.test(detail))
    return "The remote branch changed. Restart Sync and review the latest version.";
  if (/does not support --atomic/i.test(detail))
    return "The remote does not support atomic branch and tag updates.";
  if (/GH013|GH006|protected branch|push protection/i.test(detail))
    return "GitHub blocked this update. Check repository rules and review the snapshot for secrets.";
  if (
    /authentication failed|permission to .* denied|could not read (username|password)|(?:error:|HTTP) 40[13]/i.test(
      detail,
    )
  )
    return "GitHub access denied. Check gh auth status and your repository permissions.";
  if (/failed to sign|signing failed|no secret key/i.test(detail))
    return "Check your Git signing key and signing agent.";
  if (/nothing to commit/i.test(detail))
    return "Git found no staged changes. Check Git filters and file modes.";
  if (
    /could not resolve|failed to connect|timed out|connection reset|RPC failed|unexpected disconnect|remote end hung up/i.test(
      detail,
    )
  )
    return command === "push"
      ? "The connection failed. Check the latest snapshot on GitHub before retrying."
      : "The connection failed. Check network access to GitHub.";
  if (command === "push")
    return "Check the remote branch and snapshot tags before retrying.";
  if (command === "clone")
    return "Check GitHub access and permissions for the temporary directory.";
  return "Check local Git settings, file permissions and disk space.";
}

function run(
  tool: string,
  args: string[],
  cwd: string,
  options: string[] = [],
) {
  const { status, stdout, stderr } = spawnSync(tool, [...options, ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      LC_ALL: "C",
      GH_HOST: "github.com",
      GH_PROMPT_DISABLED: "1",
      GIT_TERMINAL_PROMPT: "0",
    },
  });
  if (status === 0) return stdout.trim();
  if (tool === "gh")
    throw Error(
      "GitHub access failed. Check gh auth status, the repository name and permissions. Sign in with gh auth login on a new Mac.",
    );
  const exit = status === null ? "" : " (exit " + status + ")";
  const hint = gitHint(args[0], stderr + "\n" + stdout);
  throw Error(`git ${args[0]} failed${exit}. ${hint}`);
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
  const git = (command: string, ...args: string[]) =>
    run("git", [command, ...args], command === "clone" ? work : path, [
      "-c",
      "credential.helper=",
      "-c",
      "credential.https://github.com.helper=!gh auth git-credential",
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "core.attributesFile=/dev/null",
      ...(command === "commit"
        ? ["-c", "user.name=Lomo", "-c", "user.email=lomo@localhost.invalid"]
        : []),
    ]);
  git("clone", "--quiet", "--depth=1", "--single-branch", url + ".git", path);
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
    git("commit", "-qm", "Snapshot " + tag);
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
