# Warp common skills, adapted for Pi

Selected skills vendored from [warpdotdev/common-skills](https://github.com/warpdotdev/common-skills), revision [`8792394ff1b655e0af451b8fabb68ef0cfcbd208`](https://github.com/warpdotdev/common-skills/commit/8792394ff1b655e0af451b8fabb68ef0cfcbd208).

Original copyright: Denver Technologies, Inc. MIT; see [LICENSE](LICENSE). These are adapted copies, not an automatically synchronized upstream installation. Review future upstream changes against the pinned revision and retain local adaptations. Bundled third-party assets carry their own license/provenance alongside them.

## Included

| Skill | Local adaptation |
| --- | --- |
| [write-pr-description](write-pr-description/SKILL.md) | Verified motivation, decisions, review guidance, and test evidence. Repository-neutral PR preparation extracted from `create-pr`; no automatic merge, attribution, or publication. |
| [resolve-merge-conflicts](resolve-merge-conflicts/SKILL.md) | Skill-relative helper, operation-aware ours/theirs, scoped staging, binary/empty-stage handling, and no symlink traversal. |
| [council](council/SKILL.md) | Pi persistent subagents, available models rather than hardcoded rosters, explicit scope and child cleanup. |
| [cross-critique](cross-critique/SKILL.md) | Bounded peer critique using retained Pi children; evidence over votes; no separate research-skill dependency. |
| [diagnose-ci-failures](diagnose-ci-failures/SKILL.md) | GitHub evidence tied to the exact PR head; repository-neutral targeted repairs extracted from `fix-errors`; diagnosis read-only by default. |
| [readout](readout/SKILL.md) | Pi evidence handoff and offline local documents. Audience/outline and verified-claim guidance incorporates `write-feature-docs`. |
| [pr-walkthrough](pr-walkthrough/SKILL.md) | Local offline reviewer-orientation diagrams, without Warp branding or hosted branding instructions. |
| [skill-doctor](skill-doctor/SKILL.md) | Pi-focused discovery/session handling, explicit inference privacy boundaries, evidence-based proposed edits without promotional output. |

Useful `update-skill` mechanics were folded into the existing [writing-great-skills](../matt-pocock/productivity/writing-great-skills/SKILL.md), not installed as another competing skill. Its added `AUTHORING.md` is also covered by this license.

Not included: `saga`, branding/Factory skills, retired spec scanners, silent Slack feedback skills, or the overlapping spec-implementation orchestration family. Other upstream skills remain in the source clone, not in Pi's skill search path.

## Loading and use

The package already exports `./skills` recursively; no additional Pi settings entry is needed. Run `/reload` after installation and check discovery diagnostics. `write-pr-description`, `resolve-merge-conflicts`, and `diagnose-ci-failures` remain automatically discoverable. `council`, `cross-critique`, `readout`, `pr-walkthrough`, and `skill-doctor` use `disable-model-invocation: true`: invoke them with `/skill:<name>` rather than automatic selection. This discovery setting does not prevent an explicitly linked skill from being read. Skill scripts resolve from the loaded skill directory, not the target repository.

Generated readouts and walkthroughs must work from `file://` without network access. Generating them can still use hosted model providers or explicitly requested research. Offline artifacts do not imply on-device model inference. Review embedded source and evidence before sharing any generated document.
