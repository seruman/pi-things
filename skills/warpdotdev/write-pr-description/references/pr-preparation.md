# Prepare a pull request

Adapted from the reusable parts of upstream `create-pr` and `fix-errors`. Use only when the user asks to prepare, open, or update a PR; description-only requests remain read-only.

## Establish scope

- Confirm the target repository, head branch, intended base, and existing PR status. Distinguish “no PR exists” from authentication, network, or permission failure.
- Inspect the branch commits and full diff against that base, plus local status. Account for unrelated or uncommitted work without staging or publishing it.
- Read repository contribution guidance and the actual PR template. Discover required checks, changelog rules, branch naming, labels, and issue-link conventions instead of importing another team's rules.
- Link real issues/specs when relevant. Never create a ticket or invent an identifier just to fill a template.

## Validate the actual candidate

Reuse recorded validation only if it covers the same candidate and environment. If relevant files changed, run the affected checks again. Discover commands from repository manifests/CI and broaden validation when shared contracts or project policy require it.

A bug fix should have a regression test exercising the reported failure at the right seam. User-facing flows may need integration or visual evidence; match the coverage to the change, rather than requiring an integration test for every PR. Report missing coverage explicitly.

If checks fail, use `diagnose-ci-failures` for CI evidence or `diagnosing-bugs` for a behavioral reproducer. Fix the causal issue with targeted commands before repeatedly running broad suites. A formatting pass that changes meaningful generated/source content invalidates affected earlier results.

Do not automatically merge/rebase the default branch to open a PR. If the branch is behind or conflicted, explain whether that blocks review and obtain authorization for reconciliation. Use `resolve-merge-conflicts` for an already-authorized operation.

## Draft, then publish only within authorization

Write the body using the main skill, with actual results, behavior changes, decisions, and specific reviewer questions. Keep private logs, credentials, and unrelated source out of it. Use a body file so shell quoting cannot reinterpret Markdown:

```bash
GH_PAGER=cat gh pr create --repo <owner/repo> --base <base> --head <branch> \
  --title '<title>' --body-file <draft-path> --draft
```

A request to open a PR permits creating the requested PR, not silently publishing unrelated commits, pushing to a different remote, force-pushing, or making it ready for review. Check what needs pushing and to where; ask when the intended publication scope is unclear. Prefer a draft unless the user requested ready-for-review. Do not let `gh` prompts choose a fork or remote without confirming the target.

For an existing PR, update only the requested metadata. Avoid adding reviewers, labels, or posting comments automatically. No synthetic co-author attribution.

Return the PR URL, base/head, and remaining validation gaps. Monitoring CI or responding to comments is a separate follow-up unless included in the request.
