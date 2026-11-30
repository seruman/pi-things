# Poteto

A pstack skill pack, vendored under [`vendor/pstack/`](./vendor/pstack/UPSTREAM.md) with a [pi adapter](./vendor/pstack/ADAPTER.md).

The extension registers the bundled skills at startup wherever it is loaded, including managed subagents. Five skills are auto-invocable: `how`, `blast-radius`, `unslop`, `typescript-best-practices`, and the bundled `deslop`. The rest are available through `/skill:<name>` or can be read by another skill.

There is no `/poteto` toggle, folder default, status indicator, or automatic `poteto-mode` injection. Skill bodies and the adapter are read when needed, not injected before every task. Old session choices and files under the pi agent directory's `poteto/defaults/` are ignored and can be deleted.

Nothing is fetched or updated at startup. Update the vendored copy with `bun run sync:pstack` and review the diff. Relative links within the pack stay unchanged.

## Files

- `index.ts`: skill registration.
- `vendor/pstack/`: upstream skills, agents, guide, licenses, provenance, and the local adapter.
- `../../tools/sync-pstack.ts`: repeatable vendoring script; preserves `ADAPTER.md`.
