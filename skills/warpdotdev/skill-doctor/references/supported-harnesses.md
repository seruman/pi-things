# Collection support and limits

## Pi (default)

`--harness pi` is the default. `--pi-home` defaults to `PI_CODING_AGENT_DIR` or `~/.pi/agent`. Normal sessions are under `<agent-dir>/sessions`; `sessionDir` in project/global settings and `PI_CODING_AGENT_SESSION_DIR` are recognized. Relative settings session directories resolve from the selected project (the launch cwd is not recoverable). Repeatable `--pi-session-dir PATH` overrides these roots; custom child storage is still added only with `--include-subagents`.

`--include-subagents` scans `<agent-dir>/subagents/by-parent/<parent-id>/<handle>/**/*.jsonl`, as used by this installation's subagents extension. A session header's `parentSession` can represent a fork/clone, not necessarily a managed child. Unknown extension layouts or externally relocated child session files require explicit `--pi-session-dir`; metadata pointers are not followed automatically. Children are selected by their own recorded cwd, not the parent's project.

Project scope uses absolute resolved cwd containment, not basename/substrings. Select worktrees/imported paths explicitly; deleted/imported paths are not automatically mapped to current repos. Pi reads only the header before scope filtering. Other inherited parsers may read a file before filtering it; use Pi or pre-isolated fixtures for strict prefiltering.

Modern Pi entries are projected along `parentId` ancestry from the last persisted entry. `--pi-leaf ID` selects a different leaf and requires exactly one in-scope session. The latest compaction boundary and context edits are applied. Branch/compaction summaries are labeled second-hand evidence; abandoned messages are not mixed into the active conversation. In-memory tree navigation with no subsequent write is not recoverable from disk. Legacy idless sessions are explicitly labeled linear. This is current model-context evidence, not complete raw historical accounting. System prompts, thinking and images are not scored; historical rule availability often cannot be established.

## Skill discovery

Pi collection recursively discovers `SKILL.md` beneath project `.pi/skills` and `.agents/skills`; with `--include-global-skills`, also `<agent-dir>/skills` and `~/.agents/skills`. Explicit roots can be files, directories, or symlinks (cycle-safe). A directory containing `SKILL.md` stops descent: its examples/references are not separately installed skills. Direct `.md` children of a discovery root are also supported; nested standalone Markdown files are not treated as skill roots.

It reads only `settings.json` resource/package fields, not auth/models/secret files. Local package sources resolve relative to their settings directory. Package `pi.skills` manifests support nonstandard roots, including this repository's `skills` and `extensions/web-tools/skills`; without a `pi` manifest the conventional `skills` directory is used. `--skills-dir` can point to a local package root. Settings `skills` roots and package allowlists are respected. `[]` disables package skills. Simple `*`, `**`, `?`, `[]`, `!pattern`, `+path`, `-path` are supported; matching exclusions remove descendants of excluded directories. Brace/extglob resource lists fail closed with a warning. Explicit roots are intentional additions, not filtered by unrelated settings.

Inventory warnings explicitly cover unsupported cases: remote npm/git package resolution (use installed local paths), `autoload:false` package deltas (skip package), full YAML/glob semantics, historical config, runtime trust, CLI/SDK/dynamic extension resources, ancestor `.agents` roots outside supplied project roots, order-sensitive +/- re-enabling, and collision precedence. No package installs or extension evaluation occurs. Basic frontmatter names, quoted/plain descriptions, folded/literal descriptions, and `disable-model-invocation` are recognized; arbitrary YAML is not. Duplicate names are warned, not claimed to match runtime precedence. Review warnings before judging coverage.

## Other inherited collectors (explicit opt-in)

| Harness | Collector ID | Source override |
| --- | --- | --- |
| Claude Code | `claude` | `--claude-home PATH` |
| Codex | `codex` | `--codex-home PATH` |
| Warp | `warp` | `--warp-db PATH` (repeatable), `--warp-data-dir PATH` |
| Grok Build | `grok` | `--grok-home PATH` |
| ZCode | `zcode` | `--zcode-home PATH` |
| Hermes | `hermes` | `--hermes-home PATH` |

`auto` and `all` scan all available supported sources and require separate cross-harness consent. These retain upstream parsing with recursive conventional skill locations; Pi settings/package-aware discovery is specific to `--harness pi`. They have not been validated against live histories. Unsupported formats should stop collection rather than imply a complete review.

## Sampling and privacy

Samples use stable SHA-256 session-identity order, independent of skill references, outcomes, or recency within the lookback. This reduces selection bias but is not a statistical effectiveness experiment. Pi includes assistant conversations without tools; a tool call is not required for useful evidence. Long transcripts show eight evenly spaced contiguous 20-entry windows with gap markers. Message/tool text is character-truncated. Short sessions are complete within the selected context, except excluded system/thinking/image content. Counters are heuristics (repeated calls and error words are not automatic defects). Parsing currently holds the Pi JSONL tree and truncated transcript entries in memory; very large sessions may need user-prepared smaller fixtures.

Collection and rendering are local. Model assessment follows Pi's configured provider routing and may send excerpts to a remote provider. Consent is required before any history access. Reports, diffs, inventory paths and transcripts remain sensitive. No telemetry or publishing is added.

## Synthetic checks

From the skill root, using Python 3.9+:

```sh
TEST_HOME="$(mktemp -d)"
HOME="$TEST_HOME" PI_CODING_AGENT_DIR="$TEST_HOME/pi" \
  PI_CODING_AGENT_SESSION_DIR="" PYTHONDONTWRITEBYTECODE=1 \
  python3 -m unittest discover -s scripts -v
```

Do not run the collector against actual history as a smoke test. Tests create temporary JSONL/config/package fixtures and do not need credentials or network access.
