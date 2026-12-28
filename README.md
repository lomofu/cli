**English** · [简体中文](README.zh-CN.md)

<div align="center">

# Lomo Fu

**Set up a new Mac. Keep your settings in sync.**

[Install](#install) · [Agent plugin](#agent-plugin) · [Setup](#setup) · [Sync](#sync) · [Privacy](#privacy) · [Releases](https://github.com/lomofu/cli/releases)

</div>

![Lomo Fu with JARVIS and two choices, Setup and Sync](docs/dashboard.png)

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/lomofu/cli/main/install.sh | sh
```

Open **`lomo`** and enter the private GitHub repository you want to use, such as `octocat/settings`. Lomo saves your choice in `~/.lomo/config.json` and opens **Setup** and **Sync**. If your shell can’t find it yet, run `~/.local/bin/lomo`.

The installer checks the archive and executable against pinned SHA-256 digests. It installs one binary in your home directory without editing your shell profile. Lomo runs on Apple silicon and Intel Macs without Bun, Node.js or administrator access.

Run `lomo upgrade` to update the current installation to the latest stable release. Check the result with `lomo --version`. On v1.0.1, run the installer once to get the upgrade command.

[Inspect the installer](install.sh) · [Custom location, upgrades and signatures](docs/install.md)

## Agent plugin

With Lomo installed, add the [Lomo CLI skill](plugins/lomo/skills/lomo-cli/SKILL.md) to your agent. Choose one pair of commands. For a local checkout, replace `lomofu/cli` with `"$PWD"` at the repository root.

```sh
# Codex
codex plugin marketplace add lomofu/cli
codex plugin add lomo@lomofu

# Claude Code
claude plugin marketplace add lomofu/cli
claude plugin install lomo@lomofu
```

Start a new session and try “Use Lomo to preview my Zed settings locally” or “Use Lomo to restore only missing Zsh files.” The agent can check tools and preview settings directly. Setup and Sync need an interactive terminal. The skill asks for approval before installing tools, uploading or applying settings.

## Setup

Choose **Setup** on a new Mac. JARVIS guides you through three steps.

1. **Developer tools.** Review the plan before anything is installed. Choose **Settings only** if you already have GitHub CLI and want to skip all tool changes.
2. **GitHub.** Use your current sign-in or follow GitHub CLI’s sign-in flow. Lomo checks that your chosen repository is private and accessible.
3. **Latest settings.** Review the seven standard groups available on the default branch. Confirm to restore missing files. Existing files stay in place.

<details>
<summary>What gets installed?</summary>

| Tool | Setup behavior |
| --- | --- |
| Homebrew | Reuse an existing installation. On Apple silicon, offer the [official installer](https://github.com/Homebrew/install) if needed. It may require administrator approval. |
| Git, GitHub CLI, vfox, uv, eza and zoxide | Install missing commands through Homebrew. |
| Oh My Zsh | Add the framework, Powerlevel10k, autosuggestions, syntax highlighting and completions without replacing your shell profile. |
| Java, Go and Python | Keep active vfox defaults. Otherwise reuse an installed version or install JDK 25, Go and Python 3.14 with [vfox](https://vfox.dev/). |
| Node.js and pnpm | Resolve the latest LTS from the [Node.js release index](https://nodejs.org/dist/index.json), make it the user’s vfox default and install pnpm under that Node.js version. Approving tool installation can change the default Node.js version. |

On Intel, install mode needs an existing Homebrew installation. A managed Mac can use **Settings only** with GitHub CLI. If an installation stops, fix the reported step and reopen Setup. Completed installations are reused.

Setup installs tools before asking to restore files. Cancelling the restore keeps those tools. Open a new terminal after restoring your Zsh profile. If your profile does not already load vfox, follow its [shell activation instructions](https://vfox.dev/guides/quick-start.html).

</details>

## Sync

**To GitHub** saves selected settings to your private repository. **To Local** downloads them and backs up any files it needs to replace.

Before your first upload, sign in with GitHub CLI and create a private repository with a README on GitHub. Snapshot transfers use `gh api` and require no Git or SSH setup. Enter the same `owner/name` on each Mac. Run `lomo repo` to change the saved repository or pass `--repo owner/name` for one run.

Choose **Zed**, **Zsh**, **Global agent config**, **Skills**, **Codex**, **Claude Code** or **Ghostty**. Only groups present at the source appear. Press **m** for Git, VS Code, vfox pins, Gemini and OpenCode.

| When | Keys |
| --- | --- |
| Home and Sync | ↑ ↓ move, Enter opens, Esc goes back. Press Space to pet JARVIS when shown |
| Choosing groups | Space toggles a row, `*` toggles all visible rows, Enter reviews |
| Reviewing changes | Type `d` for paths, `s` for skills or `y` to confirm, then press Enter. Enter alone cancels |
| Viewing details | ↑ ↓ scroll, Space pages forward, Esc returns to review |

The progress bar counts completed steps or verified files. A moving light means the total is unknown. Run `NO_MOTION=1 lomo` to turn off animations.

Every changed upload gets a UTC tag and a GitHub Release. Repeating an unchanged upload creates neither. [See exactly what moves](docs/configuration.md#what-moves) or [recover a file from backup](docs/configuration.md#recover-a-file).

## Privacy

Your settings live in a separate private repository. Lomo checks its identity and visibility, replaces home paths and masks supported credentials. **Inspect the masked files before confirming an upload.** A script, internal URL or unusual credential can escape automatic detection.

- Sign in to your apps separately. Keep secrets in a credential manager. The snapshot itself is ordinary Git content.
- Restore only from a trusted source. Shell settings and agent skills can run code when used.
- Keep local backups private. They may contain the original credentials.

## Development

With Bun 1.3.1 on your PATH, run this from the repository root in an interactive terminal.

```sh
make dev
```

`make` is shorthand for `make dev`. Both install missing dependencies from `bun.lock` and open the menu from source without replacing your installed `lomo`.

- `make setup` installs project dependencies only.
- `make check` runs the TypeScript checks and tests.
- `make build` compiles the React and Ink CLI into `dist/lomo` for your Mac.

Tests use temporary directories and synthetic settings. Keep personal files, private repository names and credentials out of contributions.

## Releases

Each push to `main` starts the [release workflow](.github/workflows/release.yml). GitHub Actions checks the code and builds signed Apple silicon and Intel archives. It creates the tag and GitHub Release, starting at `v1.0.0` and increasing the patch number for each subsequent push.

The release commit pins the version and installer checksums. Actions fast-forwards `main` to that commit if no newer push has arrived. Run `git pull --ff-only` after a release. To retry a failed run, rerun it in Actions.

[Configuration reference](docs/configuration.md) · [Report a bug](https://github.com/lomofu/cli/issues) · [MIT license](LICENSE)
