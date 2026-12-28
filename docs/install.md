# Installation and upgrades

[Back to the toolbox](../README.md) · [Release files](https://github.com/lomofu/cli/releases)

The [quick install](../README.md#install) downloads a macOS binary from a versioned GitHub Release. The version, archive checksums and binary checksums are pinned in [install.sh](../install.sh). Each release also includes its own copy of the installer.

## PATH

If the full path works but your shell reports `command not found`, add the following line once to your shell profile. For a Zsh login shell, use `~/.zprofile`.

```sh
export PATH="$HOME/.local/bin:$PATH"
```

Open a new terminal and verify the active executable.

```sh
command -v lomo
lomo --version
```

## Custom prefix

```sh
curl -fsSL https://raw.githubusercontent.com/lomofu/cli/main/install.sh | sh -s -- --prefix "$HOME/tools"
```

This installs `$HOME/tools/bin/lomo`. The prefix must be an absolute path. For a shared installation, an administrator with write access can choose a system prefix such as `/usr/local`. The script never elevates privileges.

## Manual installation

Download the archive and its matching `.sha256` file from the [same release](https://github.com/lomofu/cli/releases/latest) into an empty directory. Run `uname -m` to choose the correct pair. Replace `VERSION` with the release number without the leading `v`.

| Output | Archive |
| --- | --- |
| `arm64` | `lomo-VERSION-darwin-arm64.tar.gz` |
| `x86_64` | `lomo-VERSION-darwin-x64.tar.gz` |

On Apple silicon, run the following commands. On Intel, substitute `x64` for `arm64`.

```sh
archive=lomo-VERSION-darwin-arm64.tar.gz
shasum -a 256 -c "$archive.sha256" &&
  tar -xzf "$archive" lomo &&
  codesign --verify ./lomo &&
  ./lomo install
```

The executable also accepts `./lomo install --prefix "$HOME/tools"`. It refuses to replace an existing file. Download checksums help detect corruption. They rely on your trust in the release source.

Both executables are ad hoc signed. GitHub Actions verifies both signatures and runs the Intel build on macOS before publishing. These builds have no Apple notarization. If macOS or an organization policy blocks execution, use the [source build](../README.md#development) in an approved environment.

## Upgrade or remove

Run `lomo upgrade` to update the executable you invoked, including an installation under a custom prefix. Check the result with `lomo --version`. The command uses the public GitHub Release and leaves your private settings repository alone. It skips updates when your version is current or newer.

Lomo reads the version and checksums from the release installer, verifies the installed build, then checks the new archive, executable, signature and version before replacing the old executable in one rename. A failed check leaves the previous executable in place. You can skip intermediate releases.

If your version predates `lomo upgrade`, rerun the installer. It recognizes the previous official release by its digest. For an older or custom build, move the old binary aside first and keep it until the replacement works.

To uninstall, remove only the installed executable you verified with `command -v lomo`. Your private repository, restored files, backups and history remain yours. Review them separately before removing any data.

## Terminal options

Set `NO_MOTION=1` to pause JARVIS and loading animations, `NO_COLOR=1` for a simplified display or `TERM=dumb` for numbered prompts. The full pixel banner needs at least 80 columns and 20 rows. Open an interactive terminal for selection and confirmation. Use `lomo --help` to see commands without opening the dashboard.
