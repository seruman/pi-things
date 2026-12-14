# Provenance and local validation

Adapted from `warpdotdev/common-skills`, commit
`8792394ff1b655e0af451b8fabb68ef0cfcbd208`, directory
`.agents/skills/pr-walkthrough/` (copied before adaptation).
Upstream source: https://github.com/warpdotdev/common-skills/tree/8792394ff1b655e0af451b8fabb68ef0cfcbd208/.agents/skills/pr-walkthrough

Upstream skill/renderer license: MIT, Copyright (c) 2026 Denver Technologies,
Inc. See `../LICENSE`; a copy at `assets/RENDERER-LICENSE` is embedded in generated
HTML so renderer redistribution retains its license. Legal notices are retained;
product branding, promotional instructions, hosted brand-guide dependencies,
output paths, and publishing instructions were removed.

Local adaptations: Pi skill-relative commands and available-tool guidance;
orientation explicitly separate from Plannotator review; supported GitHub comment
queries; 1–4 complexity-scaled views; offline inline D3; safe HTTP(S) links,
escaped text/data; finished-artifact validation.

## Bundled D3

- Package/version: `d3@7.9.0`, upstream https://github.com/d3/d3/releases/tag/v7.9.0
- Download: https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js
- File: `assets/d3.min.js` (unmodified)
- SHA-256: `f2094bbf6141b359722c4fe454eb6c4b0f0e42cc10cc7af921fc158fceb86539`
- License download: https://cdn.jsdelivr.net/npm/d3@7.9.0/LICENSE
- License: ISC, Copyright 2010–2023 Mike Bostock; `assets/D3-LICENSE`
- License SHA-256: `3e6849627f74ff73c257a3ae1efb574015d94fc1035c05ec3c15805165efcbc4`

Generation verifies the D3 source checksum and embeds both the library and its
full license. No CDN request is made by generated HTML. Evidence links can still
navigate online when deliberately clicked. Do not add remote resources to the
artifact. Generated HTML also sets a restrictive CSP: inline scripts/styles only,
no connections, no base/form actions, and only data/file images. This does not
replace escaping or URL validation.

## Artifact validation

The separate `scripts/validate_d3_canvas.py` helper can validate a finished
artifact in an already-installed browser. Visual quality, exact arrowhead
placement, prose accuracy, and custom media still require manual review.
This validator is not a general HTML security auditor: use the bundled
template, not arbitrary active HTML.
