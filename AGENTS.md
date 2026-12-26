# Lomo Fu CLI

This public repository builds `lomo` for macOS with Bun 1.3.1, TypeScript, React and Ink. Keep the English JARVIS home menu focused on **Setup** and **Sync**. Other tools have command-line entry points.

## Development

- Use `make dev` in a terminal. Run `make check` and `make build` before publishing a change.
- Test with synthetic settings and temporary home directories. Check that Setup preserves existing files, Sync backs up replacements and a repeated sync makes no changes.
- Keep personal paths, credentials, private repository names, settings and snapshots out of this repository, logs, issues and release assets. Use a GitHub noreply address for commits.
- Publishing the CLI never authorizes uploading settings. Keep private snapshot releases separate.

## Releases

Every push to `main` triggers [the release workflow](.github/workflows/release.yml). GitHub Actions assigns the version, runs checks, builds both macOS archives, publishes their checksums and installer, and creates the tag and GitHub Release. Leave tagging and packaging to Actions.

Check the run, Release assets and `main` installer before reporting success. Fast-forward your local branch after the installer update. Re-run a failed workflow for its original push.

## Agent skills

### Issue tracker

Track specs and tickets in [GitHub Issues](https://github.com/lomofu/cli/issues). See [issue-tracker.md](docs/agents/issue-tracker.md).

### Triage labels

Use the five standard Matt Pocock triage labels in [triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Setup and Sync share one domain. See [domain.md](docs/agents/domain.md) for glossary and decision records.
