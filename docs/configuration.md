# Configuration snapshots

[Back to the toolbox](../README.md) · [Install](install.md)

A snapshot is a set of home-relative text files in the `snapshot/` directory of your private Git repository. Lomo reads the default branch through `gh api`. It compares file IDs locally for uploads and verifies the downloaded files in a temporary directory for restores.

## Local settings

The installer never asks for a repository. The first time you open the menu, Setup or Sync, enter a private GitHub repository as `owner/name`. Lomo saves the name locally before GitHub sign-in. It checks access and visibility when connecting. Press Enter on an empty line to cancel.

Run `lomo repo` to replace the saved choice in `~/.lomo/config.json`. The `--repo owner/name` option bypasses the file for one run. If you previously used `LOMO_REPO` or relied on the old account default, enter your existing repository once. Lomo no longer reads that variable.

The entire `~/.lomo/` directory stays out of snapshots. Earlier backups and history remain in `~/.local/state/lomo/`.

Settings sync needs an authenticated GitHub CLI with access to the repository. Run `gh auth status` to check your account. Snapshot reads and writes use the GitHub API on github.com, independent of Git credentials and SSH settings. Create a private repository with an initial commit, such as a README, before the first sync.

## What moves

Setup restores missing files from Zed, Zsh, global agent config, Skills, Codex, Claude Code and Ghostty. Both sync directions show the same standard groups when available. Press **m** to include additional groups in the picker.

The [source allowlist](../src/snapshot.ts) defines the boundaries. Files outside those paths are excluded.

| Group | Included | Local considerations |
| --- | --- | --- |
| Zsh | Zsh startup files and Powerlevel10k preferences | Setup includes common plugins and Powerlevel10k. Install fonts separately. |
| Git | Global Git configuration and ignore files | Name, email and signing key in the user section stay local. |
| Global agent config | Shared instructions, relink helper, MCP settings and Markdown agents | Missing instruction aliases can be recreated for Codex, Gemini and OpenCode. |
| Codex | Portable preferences, MCP definitions and custom TOML agents | Project trust, hook state, marketplaces, runtime state and device identifiers stay local. |
| Skills | Selected folders with a SKILL.md under shared, Codex and Gemini roots | Same-name Codex links to shared skills use a small link marker. |
| Claude Code | Settings and CLAUDE.md | Sign in separately on the destination. |
| Other agents | Gemini settings and agents, OpenCode JSON and JSONC | Available under More. |
| Zed | [Global settings, extensions, keymaps, tasks and local resources](#zed) | Project SDK pins and conversations stay local. |
| VS Code | User settings and keyboard shortcuts | Profiles, history and extension storage stay local. |
| Ghostty | Terminal preferences | Install the referenced fonts separately. |
| vfox | Runtime pins in `.vfox.toml` and `.tool-versions` | The SDK binaries themselves stay local. |

Files must be UTF-8 text at most 2,000,000 bytes each. Lomo skips unsupported paths, suspicious content and binary files. A rejected file in a scanned skill skips that skill as a unit. Hidden files and common build directories inside skills are ignored. Skips can include harmless documentation with example tokens or paths. Check REVIEW.txt before relying on a snapshot.

## Zed

Lomo reads the global files below. It never edits the running editor during a preview.

- `~/.config/zed/settings.json`, `keymap.json`, `tasks.json` and `debug.json`
- Top-level JSON files in `themes/` and `snippets/`, plus `snippets.json`
- `shell/.zshrc` and `shell/select-sdk.zsh` when present

During capture, Lomo adds installed extension IDs to [Zed’s auto_install_extensions setting](https://zed.dev/docs/reference/all-settings#auto-install-extensions). Explicit choices in the source settings, including `false`, take precedence. Existing JSON comments are retained. Zed handles extension installation when it loads those preferences. Extension versions are not pinned. Network access may be required.

The snapshot excludes extension binaries, conversation databases, saved prompts, caches, workspace history and per-project SDK choices. Install custom fonts separately. If the Java language server points at a missing vfox JDK, Lomo uses the active vfox Java installation when available. It leaves working JDK paths and custom paths alone.

## Review and publish

1. Open **Sync → To GitHub**. For a separate offline inspection, `lomo preview` creates a temporary masked copy and a `REVIEW.txt` inventory. Delete that copy when finished.
2. Choose groups with Space and press Enter. Selecting Skills includes all eligible folders by default. At review, type `s` and press Enter to choose individual skills. Use `/` to filter the list.
3. Type `d` and press Enter to see paths, skips and masking counts. Use ↑↓ to scroll, Space to page forward and Esc to return. Inspect the masked files in the review directory while the prompt is open. To change a file, cancel, edit the original and start again.
4. Type `y` and press Enter to send or press Enter alone to cancel. Lomo rechecks the private repository and the reviewed commit. It sends only the reviewed changes, preserving other files. GitHub’s `updateRefs` operation updates the branch and creates a UTC `snapshot-*` tag together. If the branch moves, restart Sync to review the latest version.

If the private repository contains `.github/workflows/snapshot.yml`, Lomo leaves release creation to that workflow. Configure it to run on pushes of `snapshot-*` tags and allow it to write repository contents. Lomo prints the Actions link after the branch and tag are updated. Check the run there to confirm publication. If a job fails, rerun it for the same tag. Repeating an unchanged upload will skip publication.

In repositories without that workflow, Lomo creates a release for the new tag through the GitHub API. If release creation fails, the terminal prints a retry command for the existing tag.

The [masking rules](../src/privacy.ts) replace supported sensitive assignments and MCP environment and header values with `__LOMO_LOCAL__`. Home paths use `__LOMO_HOME__`. For example, a supported Zsh assignment appears in the private snapshot as follows.

```sh
export DEMO_API_KEY="__LOMO_LOCAL__"
```

When restoring, an existing matching local assignment is reused. Missing credentials are omitted. Supply them separately on a new machine. The snapshot does not encrypt arbitrary text. If a real secret reaches Git, revoke or rotate it and address the repository history.

## Restore settings

Use **Setup** on a new Mac. An existing file, even an empty file created by an editor, is preserved. Choose **Sync → To Local** to replace selected files intentionally. Close apps that rewrite their settings before confirming.

Both commands read the current default branch. Select only trusted configuration and inspect the directory shown in Details. Settings outside the supported local-value rules are replaced as whole files. Unselected files remain untouched. Missing source files do not trigger deletions. Repeated unchanged uploads do not create extra releases.

## Recover a file

A sync saves the existing files it is about to replace under `~/.lomo/backups/<run>/`. The terminal prints the exact directory. Each file is replaced atomically. An interrupted run can leave a mix of old and new files.

1. Find the relevant backup directory and close the program that owns the file.
2. Compare the backup and destination locally. Preserve any more recent edits you want to keep.
3. Copy the backup back to its original path relative to your home directory. Reopen the program and verify the setting.

Backups may contain original, unmasked credentials. Successful operations with changes are recorded in `~/.lomo/logs/history.log`. Keep both locations private.

## Other tools

Run `lomo doctor` to locate tools on PATH, `lomo repos` to see nearby Git checkouts or `lomo skills` to browse installed skills. They remain available outside the main menu.

For existing workflows, `lomo config setup` still opens the settings-only picker, `lomo config sync` goes straight to local restore and `lomo config publish` uploads. The shorter `lomo setup` starts the new Mac workflow and `lomo sync` always asks for a direction.
