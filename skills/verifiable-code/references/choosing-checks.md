# Choosing checks by risk

Use the repo's existing tools first, and ask before adding a framework.

- **Pure logic**: example tests plus property-based tests. Writing the property
  is the hard part; derive it from the spec.
- **Small functions with precise intent and adversarial inputs** (caps,
  permissions, parsers, encoders, small state machines): prove them if the repo
  has proof tooling; otherwise check exhaustively up to a stated bound.
- **Concurrency and distributed protocols**: model them and check every
  interleaving at small bounds (2 to 3 actors, a few steps). Most such bugs show
  up within about 20 steps, and random runs miss the longer ones. A
  purpose-built explorer over your own code also works. Without either, the
  claim goes under "not covered". Every model needs conformance evidence
  (see the model-conformance reference).
- **Adapters to real dependencies**: test against the real dependency where the
  repo does, and against fakes that misbehave the way the real one does: errors
  that change between retries, expiring tokens, conflicts with your own
  retries, writes applied after a timeout. A scripted fake server driven by the
  real client library is closer to reality than a mock.
- **Faults**: go through every failure point rather than a random sample.
  Cancel at every await. Make the other side go silent after each of its
  messages. Let every call hang. Kill and restart. Partition. Count a fault as
  covered only when it was really injected; a mock that returns an error does
  not count.
- **Whole-system simulation**: run the system with faults and timing variation
  under a seed that replays exactly. Force the rare transitions to happen and
  fail the run if it never reached them. Check properties over intervals, not
  only at sampled moments.
- **An end-to-end invariant under faults**: for example, replicas that must
  apply the same sequence compare a running hash after every step. After faults
  stop, check that progress resumes and state converges.
- **Differential checks**: model against code, old against new, two
  independent implementations, one worker against many, equivalent inputs that
  must give equal results. Aim inputs at boundaries: multi-byte text, lengths at
  and around caps, reordered and repeated events.
- **Generated inputs over fixed suites**: an agent can learn to pass a fixed
  suite but not inputs it has not seen.
- **Broken assumptions on purpose**: run with one assumption violated and check
  that exactly the properties depending on it fail and the rest still hold.
- **Runtime or test-time monitor**: check every observed state and transition
  against what the model allows.
- **Memory-ordering claims**: a green run on strong-memory hardware proves
  nothing. Use a weak-memory checker with positive and negative controls, or a
  precise argument.
