# Confirming a finding

Gather evidence first and choose a verdict only after trying to reproduce.

## Evidence

Record: the code and the call chain from a public entry point; a concrete
trigger; any safeguards in the way; what developers said about this behavior in
issues, commits, comments and tests; and whether it is already reported,
including in recently merged pull requests.

## Reproduce

Trigger the finding the way real use would, through public interfaces with
legitimate inputs. Escalate one level only when the previous level failed, and
record each attempt:

1. Public API only.
2. Timing help: sleeps, or the system's own fail points.
3. Injecting a state the real system can reach. Show the call sequence that
   reaches it.
4. A minimal delay inside the code at the race window.

Keep the system's logic and state legitimate throughout: preloaded illegal
state, calls to private functions, edited logic or impossible inputs produce a
reproduction of something the real system cannot do.

- Success is observable harm: a crash, a hang, wrong data, a violated property.
  An odd internal value is not enough.
- For liveness, show that the condition for progress holds and stays true, that
  what progress depends on keeps running, and that progress still has not
  happened after several times every timeout.
- Confirm it is the same finding: same steps, same property, same code path.
- Try every path the mechanism touches: create, update, delete, crash recovery.
- Wrap every test and build in an outer timeout. A timeout that fires is
  evidence to explain.

## Verdict

Choose one:

- **Reproduced**: harm observed through real interfaces.
- **Masked**: a real defect whose harm a safeguard prevents today. Name the
  safeguard and show it fires.
- **Environment-limited**: a real defect this environment cannot trigger. Give
  a sound argument and the exact limit.
- **Model or property artifact**: the failing case needs something the code
  cannot do. Cite the missing guard and fix the model.
- **False positive**: not a defect.
- **Needs more info**: undecidable after the steps above.

A defect no real caller can reach is an observation, not a bug. Severity
follows the consequence, not how easy reproduction was; when unsure between two
levels, choose the higher and say why.
