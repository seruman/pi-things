---
name: council
disable-model-invocation: true
description: Run a model-diverse subagent council to investigate the same problem from multiple perspectives, compare findings, and produce a final recommendation. Use this skill whenever the user asks for a council, second opinions, multiple agents/models to evaluate one question, parallel investigation, red-team/blue-team comparison, or help deciding between competing technical approaches.
---

# Council

Use this skill to coordinate multiple subagents investigating the same question, with different models first and different assigned perspectives second, then synthesize their reports into one recommendation.

This skill is best for judgment-heavy tasks: architecture tradeoffs, risky bug fixes, code review red-teaming, rollout decisions, incident analysis, and “is this alternative worth pursuing?” questions.

## Workflow

### 1. Frame the council question

State the decision the council should answer in one sentence. Identify:

- the competing options or hypothesis under review;
- the codebase, branch, PR, issue, design, or artifact to inspect;
- whether agents should be read-only or may make code changes;
- the final decision criteria, such as correctness, risk, implementation cost, testability, rollout safety, or product behavior.

If the user’s request is ambiguous, ask only the minimum clarification needed. Otherwise choose sensible defaults and proceed.

### 2. Choose council members

Prioritize model diversity. A council should not default to three agents on the same model with different angles; use that only when the available launch configuration cannot provide multiple useful models, or when the user explicitly asks for one model. If model diversity is unavailable, say so briefly before falling back to perspective-only diversity.

Use two or three members by default, with a bounded investigation scope. Choose from models and providers actually available in this Pi session; inspect model-discovery tools or ask the user when that information is unavailable. Never invent IDs, install providers, or inspect credentials to assemble a roster.

Prefer distinct available model families for architecture/correctness, implementation/testability, and contrarian/security analysis. An open-source model is optional, not a prerequisite. Respect user model and cost preferences; disclose substitutions or a same-model fallback. Local child processes still send prompts to their configured provider: do not claim that local spawning means private on-device inference.

Assign both a model and an angle to each member. Avoid making the angles redundant with the models; for example, do not ask all members to do general architecture review. Useful angle combinations include:

- architect/correctness reviewer;
- implementation/testability reviewer;
- red-team, security, performance, or product-risk reviewer;
- contrarian “argue against the obvious solution” reviewer.

Use Pi's persistent child tools through `codemode`: discover their current schemas if needed. `tools.agent_spawn` takes per-child `provider`, `model`, `thinkingLevel`, `cwd`, and `prompt`; prefer `background: true`. For read-only councils also set `tools: "readonly"` and explicitly prohibit edits. Launch independent members in parallel, retain their handles, and inspect the returned resolved model settings.

For read-only investigations, keep all children in the same checkout. Only if implementation/prototyping is authorized, use the `git-wt` skill to isolate each writer's worktree and branch. Worktree creation is not authorization to commit, merge, push, or remove local work.

### 3. Brief before launching

Briefly state the planned members, angles, and scope. A direct request for a council authorizes a proportionate read-only council; ask before materially expanding its scope, using an unexpected provider, or enabling writes. Do not create a redundant approval round for an already specified roster.

The shared brief should include:

- repository path or artifact location;
- current branch or base context;
- the exact question to answer;
- relevant background and known concerns;
- required files/symbols to inspect, if known;
- constraints, especially read-only/no commits/no PRs;
- expected report format.

Give each child a short display name and a self-contained prompt. Include all task-critical constraints before it starts; do not rely on a later steering message arriving before work begins.

### 4. Ask for structured reports

Ask every council member to return:

1. exact file paths, symbols, docs, or evidence inspected;
2. the current behavior or current implementation;
3. the alternative being evaluated;
4. correctness risks and edge cases;
5. implementation and testing cost;
6. recommendation: keep current approach, pursue alternative, or use a hybrid;
7. confidence level and unknowns.

Encourage independence. Do not share one child’s findings with the others unless you are intentionally doing a second-round critique.

### 5. Collect reports

Read completion messages as they arrive. Do not rely on lifecycle success alone; the useful output is in the child’s report.

If a report is missing key evidence or makes an unsupported claim, send a focused follow-up with `tools.agent_send({ handle, message })` to the same child. Reuse children because they retain context. Background completion arrives automatically: do independent work or end the turn rather than poll or routinely call `agent_wait`.

If reports genuinely diverge, use the sibling `cross-critique` skill for one bounded critique round before synthesis. Keep those children alive until follow-ups finish, then explicitly stop every child with `agent_stop`. Use `agent_list` to recover handles after compaction; a display name is not a handle. If child tools are unavailable, state the limitation and offer a single-agent comparison—do not label it independent consensus.

### 6. Synthesize the recommendation

Compare the reports by evidence quality, not by vote count. In the final answer:

- lead with the recommendation;
- call out consensus and disagreements;
- explain why the recommended option wins against the decision criteria;
- explicitly address the user’s stated concern;
- include relevant file paths/symbols without overloading the answer;
- distinguish “do now” from optional future hardening;
- mention confidence and material unknowns.

Prefer a concise decision memo over a transcript summary. The user needs the distilled recommendation, not every intermediate detail.

## Final answer template

Use this shape unless the task calls for something different:

```markdown
## Recommendation

[One or two sentences with the decision.]

## Why

- [Key reason 1]
- [Key reason 2]
- [Key reason 3]

## Tradeoffs and risks

- [Risk or caveat]
- [Testing/rollout implication]

## Final call

[Concrete next step: merge current change, pursue alternative, hybrid, run tests, etc.]
```

## Practical notes

- If the council is read-only, tell children not to modify files, commit, create branches, or open PRs.
- If the council involves PR or branch work, follow the repository’s normal version-control rules and use isolated worktrees for parallel local edits.
- If the council is about code review feedback, mark review comments resolved only after the underlying issue is actually addressed.
- Do not expose internal child agent IDs in user-facing summaries unless the user explicitly asks for them.
