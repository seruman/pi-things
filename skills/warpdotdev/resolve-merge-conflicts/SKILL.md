---
name: resolve-merge-conflicts
description: Resolve Git conflicts using compact conflict hunks and index-stage previews. Use when a merge, rebase, cherry-pick, or stash application stops on conflicts, or Git reports unmerged paths.
---

# Resolve merge conflicts

Start with compact context, expanding to surrounding code and callers whenever intent is unclear. A small textual merge can still break a semantic contract.

`SKILL_ROOT` below means the absolute directory containing this skill, not the target repository's `.agents` directory. The bundled helper only reads Git and files; it does not resolve or stage anything.

## 1. Establish the operation and inventory

```bash
git status --short
git status
python3 "$SKILL_ROOT/scripts/extract_conflict_context.py" --repo "$REPO"
```

Identify the ongoing operation and preserve unrelated staged/unstaged work. Don't start a new merge/rebase, abort the current operation, reset, or stash without authorization.

## 2. Read one conflict

```bash
python3 "$SKILL_ROOT/scripts/extract_conflict_context.py" \
  --repo "$REPO" --file path/to/file --context 3 --max-lines 60
```

The helper shows conflict hunks, surrounding lines, ours/base/theirs, and a compact diff. `--json` emits structured output; `--all` expands every unresolved file. Output can be truncated: read omitted code before making a decision that depends on it. The marker parser handles standard seven-character Git markers (including diff3 base sections). Custom `conflict-marker-size` values need direct inspection; a zero hunk count does not mean an unmerged file is resolved.

Index stages are **1 = base, 2 = ours, 3 = theirs**. Their meaning depends on the operation:

- **Merge:** ours is the checked-out branch; theirs is the incoming branch.
- **Rebase:** ours is the upstream plus commits already replayed; theirs is the commit being replayed. This often reverses the user's intuitive “my branch” meaning.
- **Cherry-pick/stash:** inspect the operation, commits, and stage contents instead of guessing from labels.

Confirm intent from both histories and relevant callers/tests. For binary, rename, symlink, submodule, modify/delete, or marker-free conflicts, inspect index modes/stages and Git metadata; don't treat a text preview as a complete resolution recipe.

## 3. Resolve and validate

Edit only the intended conflicted regions. Taking a whole side with `git checkout --ours -- path` or `--theirs` discards the other side's changes: use it only after checking that is the intended resolution. Don't blindly regenerate lockfiles or generated output without locating their source inputs.

For each resolved file:

1. Inspect the resulting diff and confirm both sides' intended behavior survives.
2. Check conflict markers are gone, distinguishing real markers from legitimate fixtures/text. The helper relies on unmerged index entries; it is not a general marker scanner after staging.
3. Run targeted tests/build/lint checks for the touched behavior.
4. Stage exactly the resolved path with `git add -- path/to/file` (or its intended deletion). Resolving a conflict requires replacing that file's unmerged index entries; do not use broad `git add .`. If it also contains unrelated user edits, pause to agree on staging rather than sweep them in. Use `git-hunks` for separate, ordinary selective staging—not to bypass unresolved index stages.

Then verify:

```bash
git diff --name-only --diff-filter=U
git diff --cached --check
git diff --cached
git status
```

No unmerged paths should remain once all resolutions are staged. Compare the staged diff against the initial inventory so unrelated pre-existing changes remain accounted for. Report resolutions and actual validation results. Continue the merge/rebase/cherry-pick only when that action is authorized; staging alone does not mean the operation is complete.
