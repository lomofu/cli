# GitHub Issues

Use `gh` in this clone. Verify that `gh repo view --json nameWithOwner` resolves to `lomofu/cli` before writing. Specify `--repo lomofu/cli` explicitly when working in a fork. Keep examples synthetic because issues are public.

**PRs as a request surface: no.**

## Specs and tickets

- Publish a spec or ticket with `gh issue create --title "..." --body-file -`. Supply the body on stdin.
- Fetch a ticket with `gh issue view <number> --json number,title,body,labels,comments`. List open work with `gh issue list --state open` and filter by `--label`.
- Create a child with `--parent <parent>` or link it with `gh issue edit <parent> --add-sub-issue <child>`.
- Record dependencies with `gh issue edit <child> --add-blocked-by <blocker>`. Check open blockers with `gh api repos/lomofu/cli/issues/<child> --jq .issue_dependencies_summary.blocked_by`. Work can start when the count reaches zero.
- If native relationships are unavailable, add `Part of #<parent>` or `Blocked by: #<number>` at the top of the child body. Check each blocker before starting.
- Change triage state with `gh issue edit <number> --remove-label <old> --add-label <new>`. Explain a resolution with `gh issue comment <number> --body-file -` before `gh issue close <number>`.

## Wayfinder

Use one `wayfinder:map` issue with ordered sub-issues for research, prototypes, questions and tasks. Pick the first open, unassigned child with no open blockers and claim it with `gh issue edit <number> --add-assignee @me`. Record the answer on the child and link it from the map's decisions.
