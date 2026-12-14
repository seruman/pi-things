---
name: readout
disable-model-invocation: true
description: Create fully offline, self-contained HTML readouts and a local index from distilled conversation findings or scoped code research. Use for /skill:readout, "write this up", "make a readout", or a readable document explaining findings or how code works. Delegate to a persistent Pi child when available.
---

# Readout

A readout turns an investigation into a durable HTML document someone can read weeks later without any of the original context. It starts one of two ways:

- **Snapshot mode** — invoked mid-conversation ("write this up"): the conversation's accumulated findings are the source material.
- **Research mode** — invoked fresh ("/skill:readout on how github webhook events are processed in the server"): there is no conversation to mine, so the investigation itself is part of the job.

Either way, invoking this skill is a **side task**. Your job as the main agent is to sharpen the scope, launch a child agent with a good brief, and get out of the way — the child verifies the supplied evidence or researches the scoped codebase and writes, keeping that (often large) work out of your context window.

## Orchestrator workflow

### 1. Sharpen the scope — ask before launching

A vague brief produces a vague document. Before launching you should be able to list the specific questions the document will answer; if you can't, interview the user first:

- Ask 2–4 targeted questions, offering concrete options rather than open prompts — take a quick look at the code or topic first so the options are real (subsystems, entry points, competing concerns). For "/skill:readout on how github webhook events are processed": which direction matters — inbound triggers, post-back, or both? a current-state reference or a gotcha hunt? which repo(s)?
- Always pin down **depth and audience**: high-level orientation vs. deep mechanics with line-level grounding; personal notes vs. shared with the team.
- Respect a shrug. "Just a high-level overview" is a valid answer — record it in the brief and move on rather than interrogating. Even then, try to extract the two or three questions the reader most needs answered; specificity is what makes a readout useful.
- Skip the interview when the scope is already specific — a snapshot of a focused conversation, or a precise research request, needs no questions. In snapshot mode the conversation usually supplies the questions; ask only when the invocation is ambiguous about which threads to include.

### 2. Compose the brief

Write a brief with an explicit **distilled evidence handoff**, not access to raw session history:

- A working title / topic, and the mode (snapshot or research)
- The specific questions the document must answer (from the conversation or the interview), plus depth and audience
- Scope: which threads/subsystems to cover, and anything to explicitly exclude
- Snapshot mode: final conclusions, supporting excerpts or approved local evidence files, exact file/line/commit provenance, corrections, uncertainty, and excluded sensitive material. Include enough substance to write without reading parent transcripts; never mine Pi session storage or unrelated histories.
- Research mode: starting pointers — entry-point files, symbols, or directories you already know about
- Absolute paths to the repos/directories that ground the work
- Each repo's hosted URL and the examined commit when known (e.g. `github.com/org/repo @ abc123`), so the document can hyperlink code references

### 3. Launch one persistent Pi child

When the subagents extension is available, use its currently exposed tools (through codemode when exposed there): `agent_spawn({prompt, name: "readout-<slug>", cwd: "<absolute repo path>", background: true})`. Keep the returned **handle**, not a session ID. The extension requires Rex and `REX_BLOCK`; do not invent unavailable tools. The child needs read/write tools for the local artifact, not a read-only tool set.

Build the child's prompt from the template below. It must include:

- The brief
- The source-material block matching the mode, including the distilled evidence payload for snapshots; children do not inherit the parent's conversation
- The instruction to read `references/doc-guide.md` from this skill's directory before writing
- The output path convention and completion protocol

### 4. Get back to work

After launching, resume whatever you were doing, or end your turn — the child's completion message arrives on its own; relay the file path to the user with a one-line description when it does. In research mode a fresh conversation may have nothing else pending; just end the turn. Do not immediately call `agent_wait` after a background spawn. Use it only for an intentional synchronous join. Answer questions or request corrections with `agent_send({handle, message})`; queued delivery does not mean processed. Children persist after completion: inspect the result, send concrete follow-up if needed, then `agent_stop({handle})` when finished.

## Child agent prompt template

Adapt this; keep the structure, and include the source-material block that matches the mode.

```
You are producing a "readout": a single self-contained HTML document that answers a
specific set of questions about <topic>, for a reader who has none of this context.

Brief:
<brief — including the questions to answer, depth, and audience>

Source material (snapshot mode):
- Parent's distilled evidence: <conclusions, approved excerpts/evidence paths, corrections,
  exact citations, confidence, gaps, and confidentiality boundaries>.
- Verify only against the approved codebase(s) at <absolute paths>. Never inspect raw
  session histories or secrets. Ask the parent via agent_reply({message}) and yield if
  essential evidence is missing; don't invent it or search other sessions.

Source material (research mode):
- Investigate directly in the codebase(s) at <absolute paths>. Let the brief's questions
  drive the investigation: trace the actual code paths, read the real implementations, and
  ground every claim in file:line references. Distinguish verified from inferred. Do not
  pad the document with generic knowledge — its value is what's true of THIS codebase.

- Repo host + commit for linked code references, if known: <github.com/org/repo @ commit>
  (otherwise derive from git; see the doc guide's "Linked code references").

Start from the canonical template at <skill-directory>/assets/template.html — its
data-readout chrome blocks must be copied verbatim so every readout looks like every
other. Before writing, read <skill-directory>/references/doc-guide.md and follow it.

Output:
- Write ONE self-contained HTML file to ~/.readouts/<YYYY-MM-DD>-<topic-slug>.html
  (create ~/.readouts if it doesn't exist; suffix -2, -3, ... if the name is taken;
  get the date from `date +%F`).
- Embed referenced source per the doc guide when a repo is checked out
  (<skill-directory>/scripts/embed_snippets.py).
- Refresh the readouts index: python3 <skill-directory>/scripts/update_index.py
  (fully regenerates ~/.readouts/index.html listing every readout).
- Keep the artifact local. Never commit, push, upload, publish, or contact external
  services as part of this task. Open with the platform's local file opener only when
  requested; otherwise report its absolute path or file:// URL.
- Run offline validation per the guide. Report checks actually performed and limitations.
- Report back to your orchestrator: the absolute file path, a 2–3 sentence summary of what
  the document covers, and anything you could not verify.
```

## Fallbacks

- **Child spawning unavailable or denied**: produce the document yourself from the same distilled evidence, following `references/doc-guide.md`; explain that delegation was unavailable.
- **Evidence missing**: ask for a bounded excerpt or verify approved source locally. Clearly label unverified claims; never silently substitute current code for a pinned revision.
- **User-provided material instead of a conversation** (transcripts, files, links): treat that material as the source; everything else in the workflow is unchanged.
