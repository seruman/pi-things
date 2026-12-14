# Model conformance

A model is only as good as its match to the code, so every model used for a
check needs conformance evidence before its results count.

- **Model the implementation, not the paper.** Follow the code's control flow,
  keep its guards, split steps where code paths diverge, and cite `file:line`
  for every condition and update. Keep every existing guard and fix in the
  model; a violation found by removing one describes different code.
- **Show the match.** Replay traces recorded from real runs through the model,
  or run model and code side by side on many inputs. Compare every field each
  step writes. A comparison that is always true compares nothing, so keep each
  comparison at full strength even when a trace fails.
- **Count coverage only from real execution.** A model step is covered when the
  code it models actually ran (a test that calls a handler directly does not
  cover the loop that dispatches it), the compared values were read from real
  state (not a mock or a predicted value), and any fault was really injected.
  Aim for at least 90% of model steps covered, and give each uncovered step a
  reason; the amount of work is not a reason.
- **Check both directions.** A model changed to accept traces must still
  satisfy the core properties. If it fails them, the change overfit the model:
  a weakened guard, an extra transition, a hard-coded trace value.
- **Check the model can fail.** Put known bad design choices back in, one at a
  time; each must produce a counterexample.
- **Check the checkers.** Corrupt one field of a recorded trace and the monitor
  must catch it at that event. Change one behavior in the real code and the
  differential check must report mismatches.
- **Tie results to a revision.** After a code change, re-run conformance before
  reusing a model result.
