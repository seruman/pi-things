# pi-things

Me just prompting the shit out of LLMs to create things I want in pi.

## Things

- [web-search / web-fetch](./extensions/web-tools/README.md)
- [model-router](./extensions/model-router/README.md)
- [subagents](./extensions/subagents/README.md)
- [session-messages](./extensions/session-messages/README.md)
- `/split-fork` — clone the current active branch into a new terminal split
- `/split-handoff <goal>` — open a focused handoff as an editable draft in a fresh, parent-linked split; its first turn performs read-only orientation and waits for approval
- `/goal`
- [poteto](./extensions/poteto/README.md) — register the vendored pstack skills
- `/comment`
- `/mdreview <file>`, `/mdreview-last`, `/mdreview-pick` — review a Markdown file, the agent's last message, or one you pick from the branch in mdreview in a Rex floating layer; what you send with `:wq` becomes the next message. Runs `mdreview` from `PATH`, or `MDREVIEW_BIN` when set
- skills:
  - [git-hunks](./skills/git-hunks/SKILL.md)
  - [git-wt](./skills/git-wt/SKILL.md)
  - [rex](./skills/rex/SKILL.md)
  - [verifiable-code](./skills/verifiable-code/SKILL.md) — specifications, verification ledgers, and mutation-tested checks
  - [Matt Pocock skills](./skills/matt-pocock/README.md)
  - [Warp common skills, adapted for Pi](./skills/warpdotdev/README.md) — PR descriptions, conflict resolution, councils, CI diagnosis, offline readouts/walkthroughs, and skill evaluation

## Install

```bash
pi install git:github.com/seruman/pi-things

# or

pi install -l git:github.com/seruman/pi-things

# or

pi install /path/to/local/clone

# IDK just see https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/packages.md
```
