# verifiable-code

An agent skill for getting code from coding agents that a human can trust
without reading it line by line. Agents load `SKILL.md`, and read the files in
`references/` only when a step needs them. This README is for humans; nothing
in the skill points to it.

## Layout

- `SKILL.md`: the workflow, terms, spec and ledger formats, mutant rules, fix
  procedure, honesty rules, finish report.
- `references/choosing-checks.md`: which kind of check fits which risk.
- `references/model-conformance.md`: showing a model matches the code.
- `references/confirming-bugs.md`: evidence, reproduction ladder, verdicts.

## Where the rules come from

- [Tianyin Xu's thread](https://x.com/tianyin_xu/status/2129526543819153431) and [Marc Brooker's "why we missed it" table](https://x.com/MarcJBrooker/status/2129325522593419324)
- [Marc Brooker, Building Correct Systems Software](https://brooker.co.za/blog/2026/11/30/correctness.html) and [What does it mean to understand what we built?](https://brooker.co.za/blog/2026/11/16/understanding.html)
- [marcbrooker/lease-client](https://github.com/marcbrooker/lease-client): spec, README, commit history
- [Specula paper](https://arxiv.org/abs/2607.25333) and [specular-org/Specular](https://github.com/specular-org/Specular): skills and source
- [Yin et al., How Do Fixes Become Bugs? (FSE'11)](https://dl.acm.org/doi/10.1145/2025113.2025121)
- [Kiro proves properties of its own harness in Lean](https://kiro.dev/blog/harness-properties-in-lean/)
- [Who checks the model checkers? (FuzzTLA)](https://protocols-made-fun.com/who-checks-the-model-checkers.html)
- [Antithesis, Finding bugs in Raft implementations](https://antithesis.com/blog/2026/finding-bugs-in-raft-implementations/)
- [Ankush Desai on formal tools as bug finders versus proofs](https://x.com/ankushpd/status/2129088995405746592)
- [Restoring Uniqueness in MicroVM Snapshots](https://arxiv.org/abs/2102.12892)
- [We Rewrote etcd in Rust with AI](https://x.com/i/article/2129656760311156736) ([slatedb/slatedb-etcd](https://github.com/slatedb/slatedb-etcd))

Skill structure follows Anthropic's [Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) and [Prompting Claude Opus 5.5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-5).
