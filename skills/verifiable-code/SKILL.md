---
name: verifiable-code
description: Makes agent-written code trustworthy without a human reading it - a spec of numbered properties and assumptions, a VERIFY.md ledger where every claim has a check that was seen to fail on a planted mutant, conformance between any model and the code, and bug findings confirmed only by real reproduction. Use when the user asks for verified, trustworthy or proven code, or when writing, changing, fixing or reviewing code whose bugs are costly - concurrency, distributed protocols, storage, locks and leases, retries and timeouts, permissions, parsers and encoders - or when specs, invariants, model checking, property-based or mutation testing come up.
---

# Verifiable code

The human reads four things instead of the code: the spec, the ledger, the
"not covered" list and the findings. "Correct" means the code matches the spec.
Make those four things honest and complete.

## Terms

- **Claim**: any statement about what the code does. Properties in the spec are
  claims, and so are comments and docs ("bounded", "thread-safe").
- **Property** (P1, P2, ...) and **assumption** (A1, A2, ...): numbered entries
  in the spec.
- **Check**: a command that tests or proves a claim.
- **Mutant**: a deliberate small break of the code that a check must catch.
- **Ledger**: `VERIFY.md`, one row per claim.
- **Model**: any second description of the behavior that gets executed or
  checked: a state-machine model, a proof model, a reference implementation.
- **Conformance**: evidence that a model matches the code.
- **Finding**: a suspected bug. It becomes a confirmed bug only through
  reproduction.

## Match the effort to the change

A small change in low-risk code needs only its affected ledger rows: update
them, re-run their checks and mutants. A new feature, a bug fix, or any change
in the costly areas named in this skill's description gets the full workflow.
Say which level you chose in the finish report.

Copy this checklist into your notes and keep it updated until every item is
done or explained in `BLOCKED.md`:

```
Verification progress:
- [ ] 1. Intent: goal, scope, priority questions, assumptions
- [ ] 2. Evidence: code read, history mined, departures from the design noted
- [ ] 3. SPEC.md written or updated (spec diff shown if behavior changed)
- [ ] 4. Code shaped so it can be checked
- [ ] 5. Checks chosen by risk (references/choosing-checks.md)
- [ ] 6. Conformance shown for every model (references/model-conformance.md)
- [ ] 7. Every check failed on its mutant and reached its case
- [ ] 8. VERIFY.md current for this revision
- [ ] 9. Failures triaged, findings confirmed (references/confirming-bugs.md)
- [ ] 10. Finish report
```

## 1. Intent

Get from the human or existing docs: the goal, what is in and out of scope,
priority questions written as "When X happens, can Y go wrong? Expected: Z",
the component interactions to follow end to end, non-obvious assumptions, and
constraints that rule out whole classes of work. If a missing piece would
change what gets checked, ask one plain question. Keep your own ideas labeled
as yours: an invented priority presented as the human's corrupts the spec.
When no human can answer (an unattended run), take the most reasonable
reading, mark it in the spec as your choice, and list it in the finish report;
the same goes for spec changes you would otherwise show first.

## 2. Evidence

- Mine the history of the code in scope: bug-fix commits, issues and pull
  requests with their full discussions, open fix PRs, tests added with fixes.
  Group past bugs by mechanism. They show where this code breaks, and their
  fixes explain today's guards.
- Look at bugs found in sibling or predecessor projects of the same kind; the
  same class often exists here.
- Treat every assertion, comment, doc, test and design note as a claim to
  check, since none of them proves the code does it.
- Note each place the code departs from its reference design, and each fast
  path that skips the normal path. Bugs concentrate there, and at boundaries
  between two representations (bytes and characters, a path and a pattern) or
  two programs, on cancel and timeout paths, between two durable writes, and
  wherever shared state changes outside the loop that owns it.
- Write down the design's implicit assumptions and check the code keeps them:
  handlers run atomically, each reply maps to its request, related durable
  fields are written together, ids stay unique across fork and snapshot,
  clocks only move forward, a dependency's retry cannot apply a write twice.

## 3. The spec

Write `SPEC.md`, or update the repo's existing spec, before the code. It is
the fixed target that code, checks and models answer to. It contains:

- **Properties.** Safety: what must never happen. Liveness: what must happen,
  as a bound with its fault budget ("after the holder crashes, another client
  acquires within B, if every call is answered within r").
- **Assumptions**, and for each property the assumptions it depends on, so a
  broken assumption shows exactly which properties are at risk.
- **Behavior** in enough detail to test and model.
- **Dependency outcomes**: for each call to an outside system, what each result
  promises: applied, not applied, or unknown. A timeout is unknown. Reporting
  unknown is always safe; reporting something definite that was not true is
  the bug.
- **Trusted base**: what is relied on without a check (services, runtime, OS
  clock and random source, toolchain).
- **Deployment requirements** users must meet for the properties to hold.
- **Out of scope**, and a status line: date and "matches the implementation".

Each property cites its source (code, issue, commit, doc) so it can be
audited. Derive properties from this implementation: when the code
deliberately promises less than the textbook design, the property says so.
Every promise in the spec, README and docs has a check behind it; remove a
promise you cannot check. Design the API so misuse is hard: preconditions
visible in the API, configuration that rejects invalid values. Show the human
every spec change before building on it.

## 4. Shape the code

- Put every decision in code that does no IO: state and event in, new state
  and an action out. Thin adapters carry out the actions. The decision code can
  then be checked exhaustively, and the adapters stay small enough to test.
- Read clocks, randomness and scheduling through hooks tests control, and keep
  those hooks out of production builds.
- Let one loop or thread own each piece of protocol state.
- Use one definition of correct everywhere: the same checker in tests,
  simulation, model checks and runtime monitors.

## 5. The ledger

`VERIFY.md` sits next to the spec. Every property, and every claim in comments,
docs and the README, gets a row; delete a claim instead of leaving it
unchecked.

```
| Claim | Strength | Check (exact command) | Mutant it caught | Reached | Revision |
|-------|----------|-----------------------|------------------|---------|----------|
| P1 mutual exclusion | exhaustive, 2 clients x 3 steps | <cmd> | fence compare removed | 10.2M states | abc123 |
| connect returns in 10 s | tested, every stall point | <cmd> | connect timeout removed | 14 stall points | abc123 |

## Not covered
- P4 under clock jumps beyond A1: no check.

## Escaped
| Bug | Where | Kind | Why we missed it | Class check added |
```

- **Strength** is one of: proved, exhaustive at stated bounds, tested, sampled,
  argued. Label each row with exactly what ran, because a bounded run reported
  as a proof is how gaps hide.
- **Reached** is evidence the check hit the case it is about.
- Results belong to a revision: the commit hash, or for uncommitted work the
  commit hash marked as uncommitted. Re-run before reusing a result after any
  change, and before committing.
- A script checks the ledger: every named check exists and every row has a
  result for the current revision. Run it in CI, and see it fail once on a
  deliberately broken ledger.
- Where coverage goes item by item (record fields, call sites, error codes,
  states, awaits), list the items mechanically and fail when a new item has no
  check, so coverage grows with the code.

## 6. Every check must fail on its mutant

- For each row, break the code in the way the claim forbids (drop a guard, swap
  a comparison, remove a timeout, skip a field), run the check and see it fail,
  then revert and see it pass. A check no mutant can fail is not checking its
  claim; fix it. A mutant that changes no behavior proves nothing; pick one that
  does.
- Keep the mutants as a re-runnable script (the small patches plus a runner
  that applies each in a separate copy or worktree and expects a failure), so
  anyone can re-check the mutant column later.
- Each test asserts it reached its case and fails when its schedules or
  generated inputs never got there; otherwise it passes without testing
  anything.
- Proofs contain no placeholders or new axioms, their assumptions can all hold
  at once (show one input that meets them all), and a deliberately false
  statement must be rejected.
- The human reviews every property and theorem statement, because a valid
  proof of the wrong statement proves nothing.

## 7. When a check fails

The property is wrong, the model or test is wrong, or the code is wrong. List
the preconditions of the failing case and look for what in the real code
prevents each one. A guard the code has and the model lacks means fix the
model. No guard means a finding: confirm it with
[references/confirming-bugs.md](references/confirming-bugs.md). Change a
property only with evidence the code never promised it, and record each
decision (precondition, guard at `file:line`, change made).

A finding in code outside the task's scope goes in the report with its
reproduction; fix it only when the human agrees, since other code may depend on
the current behavior.

## 8. Fixing a bug

Fixes often introduce new bugs, concurrency fixes most of all, usually because
the fixer looked only at the reported path or did not know the code.

1. Read the history of the code being fixed.
2. Write a reproduction that fails on the current code; run it and see it fail.
3. Fix it; see the reproduction pass.
4. Check every path that reaches the same state, then search the codebase for
   the same pattern and check each hit.
5. Run the full suite.
6. Keep the reproduction as a check, with the original bug as its mutant.
7. A fix proved in a model still needs conformance for the code change.

## 9. When a bug gets past you

A bug found later (by the human, CI, production, another agent) gets an
"Escaped" row: where it was, what kind, why the checks missed it. The usual
reasons: a fake was kinder than the real dependency; a comment or doc claimed
something nothing checked; a proof or test covered less than it said or left a
field out; a test tool behaves unlike the real runtime; an API promise had no
test; an environment assumption (fork, clock, retries) was never checked. Then
add a check that catches the whole class ("every blocking call has a bound",
not "this call has a timeout") and show it fails when the original bug is put
back.

## 10. Second opinion

For risky changes, recommend that the human run a separate review: a fresh
agent or bug-finding tool given only the spec, the code and the ledger, asked
to report every finding with a reproduction. The author tends to miss what its
own checks miss. Leave starting that run to the human, since it costs their
budget.

## 11. Keep the checks honest

These rules have no exceptions, because a check bent to pass hides the very bug
it exists to catch:

- Keep every check, assertion, property, timeout and model comparison at full
  strength; never delete, skip or loosen one to get green, and never make a
  fake kinder.
- When you believe a check is wrong, stop, explain why in the ledger, and ask.
- Report only results you ran in this session, on this revision.
- When you cannot finish, write `BLOCKED.md`: what you tried, what failed, what
  you need. An honest stop is a good outcome; a false "done" is the worst one.

## 12. Later changes

First decide whether the change alters behavior, properties or assumptions in
scope. If not, record why and re-run the existing checks. If so, update the
spec, the models and their conformance before anything else. Earlier results
count only within their recorded coverage and revision.

## 13. Finish report

In this order:

1. Effort level chosen and why.
2. Spec diff: properties, assumptions, dependency outcomes.
3. Ledger summary: each claim, its strength, and that its check failed on its
   mutant.
4. "Not covered", newest changes first.
5. Findings with verdicts and severity.
6. Escaped bugs and the class checks they produced.
7. Anything blocked.
