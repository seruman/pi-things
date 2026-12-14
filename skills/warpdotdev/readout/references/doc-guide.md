# Readout document guide

A readout is the durable artifact of a conversation-length investigation. The reader may be the author weeks later, or a teammate who has none of the conversation's context. Every choice below serves standalone readability.

## The one hard requirement: self-contained

One `.html` file, fully functional from `file://` without network. All CSS, JS, source excerpts, diagrams and images must be embedded; use system fonts, inline SVG or image data URIs. No remote scripts, styles, fonts, images, fetch/XHR, lazy CDN loading, token forms, service workers, or local-server requirement. There are no click-time resource exceptions. Ordinary external anchors may remain as optional user-click navigation; the readout must not need them. Keep the template's restrictive Content-Security-Policy as defense in depth, not as a substitute for removing dependencies.

## The canonical template — chrome is fixed

Readouts share one visual identity so the library reads as a set; small per-document styling drift is a bug. Start every document from `assets/template.html` (in this skill's directory, next to `references/`) and fill its slots:

- The `<style data-readout>` and `<script data-readout>` blocks are the shared chrome — copy them **verbatim** and never edit them. They fix the warm-paper serif typography and palette (light + dark), the sticky Contents rail with scrollspy, the header anatomy, section rules, callouts, badges, tables, figures, collapsibles, and the provenance footer.
- The header anatomy is fixed: a mono uppercase `.kicker` (repo · context · readout type), the `h1` title, a one-line `.subtitle` framing the document, and a mono `.meta` line (date · audience · `org/repo@commit` pin).
- Use the template's classes — `.callout` (+ `.callout-label`, `.warn`), `.badge` (`good`/`bad`/`neutral`), `.table-wrap`, `figure`/`figcaption`, `<details>` — rather than inventing parallel patterns.
- Document-specific CSS (a diagram's dimensions, a one-off content element) goes ONLY in the empty `<style data-doc>` block, and must not override the chrome's tokens or selectors.

## Linked code references

When the repository's host and the examined commit are known, make every `file.rs:123` reference a real hyperlink into the code — e.g. `https://github.com/<org>/<repo>/blob/<commit>/<path>#L123`, with `#L10-L25` for ranges, and link code-snippet captions the same way. Pin links to the commit, never a branch, so they stay valid as the code moves. Get the remote and commit from `git remote get-url origin` / `git rev-parse HEAD` when the repo is checked out; otherwise use whatever the source material states. If the host or commit is unknown, keep references as plain monospace text — never guess URLs.

### The code pane

Inline `assets/code-pane.html` verbatim before `</body>`. Clicking a GitHub blob citation opens an offline, line-numbered plain-text pane; close/Escape, resizing and repeat navigation require no network or storage permissions. Modified clicks and the pane's optional GitHub anchor remain ordinary navigation. Other hosts use inline excerpts in the body; the helper supports GitHub URLs only.

Run `python3 <skill-dir>/scripts/embed_snippets.py <doc.html> --repo <checkout> [--repo <another-checkout>]` after writing. It parses actual anchors, verifies immutable hexadecimal commits locally, and embeds **only cited inclusive line ranges**, merging overlapping/adjacent ranges without filling gaps. No added context lines or whole-file defaults. A citation without `#Lx`/`#Lx-Ly` fails unless you explicitly approve that file with repeatable `--full-file 'org/repo@commit:path'`. Review confidentiality before that choice.

The payload maps `org/repo@commit:path` to `{commit: resolvedCommit, path, full: boolean, ranges: [{start: N, text: "..."}]}`. Line numbers are original numbers, not excerpt offsets. JSON escapes `<`, `>` and `&` so source cannot close the script element; the viewer uses textContent, never source-as-HTML. Uncompressed UTF-8 avoids browser decompression dependencies. Exact commit/path provenance is shown in the pane.

Missing checkout, missing pinned commit, binary content, unsafe path or invalid/out-of-bounds range fails the entire embedding operation with nonzero status and leaves the document unchanged. Never substitute HEAD or fetch missing content automatically. Resolve the problem or remove the citation and explicitly record the evidence gap before finalizing. Rerunning replaces stale snippets. A missing/malformed payload or uncovered range displays an honest offline-unavailable message, never unrelated source or a credential form.

## Content

- **Document the refined end-state, not the chronology.** Conversations wander and self-correct; the readout presents the final, corrected understanding. Keep a discarded belief only when it's an instructive gotcha — those earn callouts.
- **Curate.** Length should track information density, not conversation length. Cut anything the reader doesn't need; a readout is not a transcript.
- **Ground every claim.** Cite `file.go:123`-style references, function and type names, endpoints. Verify references against the codebase before asserting them — a doc with a wrong line number loses the reader's trust for all the right ones too.
- **Distinguish verified from inferred.** If something was concluded in conversation but not confirmed in code, say so.
- **Open with an executive summary** — a few sentences a reader can stop after and still have the headline understanding.
- **Give the document a one-sentence `<meta name="description" content="...">`** — the readouts index page (`~/.readouts/index.html`, regenerated by `scripts/update_index.py`) uses it as the entry's summary line.
- **Close with a provenance footer**: date, what conversation/investigation it came from, which repos (and commit, if relevant) were examined.

## Audience, truth and confidentiality gates

For a focused snapshot, the brief already establishes the reader and scope: do not impose an interview or approval ceremony. For a new feature guide or broadly shared research document with unsettled scope:

1. Propose a short content plan: audience, reader task, problem, desired outcome, content type (conceptual/procedural/reference/troubleshooting), key scenarios and explicit exclusions. Ask for approval **before** outlining when these choices are material.
2. Then propose an outline derived from that plan, separating verified facts from questions needing confirmation. Wait for approval before drafting; if the audience changes, revise the plan too. Do not bundle both approvals into one message.
3. Verify commands, UI strings, settings paths and behavior against approved source. A spec describes intent; it is not evidence that a feature shipped. Label proposed/unreleased behavior and uncertainty; never turn assumptions into facts.
4. Before including internal architecture, endpoints, schemas, customer details, screenshots or source excerpts, confirm their suitability for the intended audience. Omit uncertain confidential material pending approval. Never include credentials or search for secrets. Review hidden JSON and data URIs as carefully as visible prose. Do not mask secrets only in the visible pane while retaining them in its payload.

Local generation is not permission to publish or commit. No PRs, uploads, identity lookups or reviewer tagging. Screenshots are optional and only from approved nonsensitive fixtures; verify their state and legibility, embed them, or explicitly note that no screenshot was verified.

## Structure and layout

The chrome is fixed; the sectioning is yours. Let the material choose it:

- Cross-platform / cross-system findings → per-system sections plus a comparison matrix
- A "how does X work" investigation → narrative explainer following the data flow
- A decision or tradeoff discussion → options, criteria, recommendation

Elements that usually earn their place in longer documents (all already styled by the template):

- Tables for anything the reader will want to compare across columns — for before/after numbers, add an explicit delta column (`<span class="delta">`)
- `<details>` collapsibles for deep-dive appendices that would bloat the main read
- `.badge` chips for statuses, HTTP codes, platform names
- `.callout` with a `.callout-label` for gotchas, cautions, and instructive discarded theories — the template styles these as a soft tint with a full hairline border; never restyle them into a left-accent stripe (a thick colored left border as the sole edge treatment is banned in readouts)
- Diagrams as inline SVG when a flow or topology is central to understanding — draw with `currentColor` so both palettes work, and size them in the `data-doc` style block

## Reading experience

The template handles column width, responsive collapse, and both palettes. What remains your responsibility:

- Wrap wide tables in `.table-wrap` so they scroll instead of overflowing on phones
- Every TOC entry must point at a real `<section id>`; nested entries use `class="sub"`
- Monospace for code, paths, and identifiers; plain text is preferred. Any optional syntax styling must be entirely inline and offline

## JavaScript

Progressive enhancement only — scrollspy, collapsibles, theme toggles, and the bundled code pane. The document must read fine with JS disabled.

## Before you finish

Run `python3 <skill-dir>/scripts/check_offline.py <doc.html>` and check the exit status; this conservative static check complements, but does not replace, browser validation. Check TOC targets, titles, description, placeholders, source provenance and absence of sensitive payloads. Python's HTMLParser is not a full HTML validator.

For the finished artifact, open it in a browser with network disabled and check TOC, details, source citations, unavailable-source message, close/Escape and resize. Check narrow viewport and JavaScript-disabled readability; main findings must remain in the body, not only in JS. Refresh the index only after validation and validate it too. Report actual checks and any unavailable browser coverage; do not claim that static inspection proves all browser behavior.
