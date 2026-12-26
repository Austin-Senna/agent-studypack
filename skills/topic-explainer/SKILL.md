---
name: topic-explainer
description: Use when turning a paper, topic, or arXiv ID into an interactive HTML explainer to learn from - short sections by priority, built to be looked up, with a Socratic tutor beside them that asks the questions and tracks a level per main topic. Triggers on "explain this paper", "help me learn X", "make me an explainer".
---

# Building a topic explainer

## Ground rules

**Two gates, neither optional.** Phase 4 is the cost gate: show the tree and the proposed
resources with their costs, and stop before spending anything on research. Phase 7 is the quality gate: never build or
publish a document that `verify.mjs` fails.

**Every question to the user is in plain words, and says what each answer changes.** The user has
not read the paper yet, so no term from it may appear in a gate question unexplained: not in the
diagnostic statements, not in the outline, not in the resource list. Write the diagnostic
statements as everyday claims ("a model that predicts the next moment well will automatically
imagine long sequences well"), never in the paper's vocabulary ("one-step accuracy implies an L2
simulator"). Describe each outline section by what it explains, and each resource by what it
changes in this explainer, with its cost. Each diagnostic statement names the background section
it decides, in its option description ("right: skips *Predicting vs. deciding*, about a minute"),
so the reader sees what they would skip; after the check, list the background sections kept and
skipped before the outline. Jargon in a diagnostic measures the wording, not the
reader: a real reader answered "not sure" to statements they could have reasoned about, because
the words were unfamiliar.

**The page is generated, never written.** The only thing you author is `nodes.json`, in the Node
schema below, with every section in the same template: `hook`, the three `spiral` layers, `wrongTurn`,
`sources`, a visual. `build.mjs` fills `assets/template.html` from it, and the page's look and behaviour
live in `assets/`. Write no HTML, CSS or JS for a page, and never edit a built `index.html`: change
`nodes.json` and rebuild. An agent handed one topic to build reads this file and
`reference/authoring-rules.md` in full first.

**Depth defaults to `quick`**: no research subagents unless the user picks resources at the gate,
and no spend beyond reading the source and one search. Research is opted into, never out of.

**Never turn Phase 7 into an LLM judge.** It is deterministic Node code and costs nothing. That
is deliberate.

## Requirements

- **Required:** Node.js 20 or later.
- **Optional:**
  - `pdftoppm` (poppler), only for cropping figures the arXiv HTML dropped.
  - A browser tool (Playwright MCP or Claude in Chrome) for screenshotting inline-SVG figures and
    for the Phase 6b visual check.
  - The Artifact tool (Claude Code connected to claude.ai) for publishing. Without it the result is
    the local `index.html`.
- **Outside claude.ai:** the chat panel uses the claude.ai viewer's `sample`
  capability and hides itself when it is unavailable; levels, ticks and the quick check still work. Mermaid diagrams load from jsDelivr, so a
  local file needs internet for them.

## Invocation

```
/topic-explainer                         # no argument → ask what to learn
/topic-explainer 1706.03762              # arXiv ID
/topic-explainer ~/papers/vllm.pdf       # local PDF
/topic-explainer https://…               # URL
/topic-explainer "KV cache eviction"     # bare topic → search, user picks
/topic-explainer explain PPO to me       # natural language → treated as a bare topic
/topic-explainer <src> --add <url> …     # extra sources
/topic-explainer <src> --depth deep      # skip the depth prompt
```

With no argument, first ask what the user wants to learn, in one plain question, and wait. Treat
the answer, like any natural-language request ("explain PPO to me", "help me understand KV
caches"), as a bare topic: strip it to the subject before searching.

An unambiguous handle (arXiv ID, DOI, path, URL) is used directly with no questions. A bare topic
triggers a search and presents 4–6 candidates. Either way, print the final source set and let the
user add or drop before anything is spent.

If a bare-topic search turns up no source of adequate quality, **stop and ask for one.** Do not
build an explainer from your own recollection and present it as sourced.

### Explore or deepen

Read the request's intent; ask only if it is unclear.

- **Explore** (the default: "help me learn X", a paper you have not read): a broad tree across the
  topic, shaped by the depth dial.
- **Deepen** ("go deeper on PPO's clipping", "I know the basics, explain why X works"): a narrow
  tree around the one idea: about 4 umbrellas, with more levels under them. Skip what the reader has
  shown they know. At the Phase 4 gate, propose resources more widely than usual, since one
  mechanism is best explained from several angles: the original derivation, a worked example, a
  critique or ablation. The breadth goes into the sources, not the tree.

## The eight phases

`<base>` is this skill's base directory, shown as "Base directory for this skill" when the skill
loads. Run every script as `node <base>/assets/...`.

### 1. Resolve source
Source → plain text.

**For arXiv, fetch `arxiv.org/html/<id>v<n>` — never `/abs/`.** The abs page is a landing page and
returns only the abstract, which looks like a successful fetch and silently starves every later
phase. Get the version number from the API first (`export.arxiv.org/api/query?id_list=<ids>`,
which takes several ids in one call and returns titles, authors, dates and abstracts). If the HTML
rendering does not exist for a paper, fall back to the PDF and say so.

A fetch that returns only an abstract when you asked for methods and results is a **failed fetch**.
Notice it and retry rather than authoring from it.

Save every source's full text to `sources.json` beside `nodes.json`, as
`[{ "label", "url", "text" }]` with labels and URLs matching the ones nodes cite. The build embeds it
so the page's chat can search and read the sources: a published page cannot fetch anything, so a
source missing here is a source the chat cannot read. Include supplementary sources a node cites.

Local paths get PDF extraction; other URLs get a plain fetch.

**Capture figures now** (skip when images are `none`; see 3a). The paper's own figure is usually the
best diagram of its own mechanism, so collect before drawing anything. List every `<figure>` in the
arXiv HTML with its caption, pick the ones that show a mechanism or the key result, and save each to
`figures/` beside `nodes.json`:

- **`<img>` figures:** download `arxiv.org/html/<id>v<n>/<src>` directly; resize to 1600px wide.
- **Inline-SVG figures:** screenshot the `<figure>` element with the browser tool, after hiding its
  `<figcaption>` (the page writes its own caption).
- **Figures the HTML dropped** (an empty `<figure>`, or a box with no content): find the page with
  `pdftotext`, locate the figure with `pdftotext -bbox-layout`, and crop it with
  `pdftoppm -r 250 -x -y -W -H -singlefile`.

Look at every capture before using it. Empty frames, caption-only crops and cut-off content all
happen, and all look like success in a file listing.

### 2. Skim
One read producing three artifacts:
- **candidate tree**: 4 to 8 top-level main sections, each with its detail in child sections. Each is a
  skill the tutor levels: a thing worth being able to explain cold, named the way you would name a
  skill ("Acceptor rules (Prepare / Accept)"). Background sections come on top of these
- **prerequisite inventory** — concepts the source assumes without introducing
- **unexplained claims** — assertions it makes but does not justify. These are the *only*
  legitimate targets for research fan-out
- **claimSummary draft and priorities**: the 5 sentences first, then P0 for the few sections a
  sentence depends on, P1 for what supports them, P2 for extras (authoring rules §7.7)

### 3. Diagnose
Two steps, and the second only runs on a yes.

**3a. Experience gate.** One `AskUserQuestion` call carrying:
1. **"Any experience with <topic>?"**: yes or no, naming the topic concretely.
2. **The depth dial.**
3. **Images**, since they are the largest cost after research fan-out:
   - **Figures and diagrams** (recommended): paper figures, Mermaid for every process, and
     subagent-drawn SVGs where neither fits. Every node gets a visual, as in a good blog post.
   - **Paper figures only**: no drawing, no Mermaid.
   - **Text only**.

   Record the answer as `meta.images`: `full`, `figures` or `none`.
4. **Quizzing**: the three options of the Quiz depth table below, each with its cost. Record the answer
   as `meta.tutor`: `off`, `light` or `full`.

On **no**, skip 3b: mark every inventory concept `known: false`, give each prerequisite a full
node, and go to Phase 4. A "no" is trustworthy because self-report errs upward (r = .29 with a
constant upward bias), so people rarely deny experience they have. A "yes" is not trustworthy for
the same reason, which is why it earns a check instead of being believed.

**3b. Rapid verification** (only after a yes). One `AskUserQuestion` call with **4–5 statements
about the actual content**, mixed true and false, answered fast. This correlates r = .71–.92 with
a full knowledge test at a third of the time. Never ask anyone to rate their own expertise here.
The tool allows at most 4 questions of 2–4 options with unique labels, so group the statements
into `multiSelect` questions ("which of these are true?") of 2–3 statements each, and give every
question a last option of its own, **"I don't know these"** (description: "none of these feel
familiar; I get the background sections"). A real reader who could not judge the statements had
only "Other" to say so, and typed "not sure" there; make the honest answer one click. Picking it,
alone or with any statement, marks every statement in that group `known: false`. With 3
statements plus this option a question uses all 4 slots, so put at most 3 statements in each.

The inventory is usually larger than five items. Rank prerequisites by how many nodes declare
them in `assumes`, probe the top 4–5, and give everything unprobed a **collapsed one-paragraph
refresher by default**. When in doubt, include the scaffolding.

The score sets **defaults**, never forks content.

### 4. Plan and gate
Merge failed items into background sections. Prune or extend the tree by depth. Print the tree in
plain words, with the background sections kept and skipped, the top-level main sections marked as what
the reader will be leveled on, each main section's priority, and for
each P0 the claim it backs, so the user can change one before anything is written.

**Then propose resources and let the user pick.** Run one search for named resources that close
this reader's gaps: prerequisites they failed or were not probed on, and claims the source asserts
without justification. Propose only resources that do something the source does not: a textbook
chapter or tutorial for a prerequisite, the paper a claim leans on, a replication or critique of a
result. Never propose one to re-explain what the source already explains well.

Present them in one `AskUserQuestion` call, `multiSelect`, grouped into questions by purpose
("fill prerequisites", "check the claims", "go further"). Each option is one resource: the label is
its short name, the description says what it adds to *this* explainer and its estimated cost
(about $1 per resource a subagent reads; more for a long paper). Size the list by depth: 2–4 for
`quick`, up to 8 for `standard`, up to 12 for `deep`. The tool caps each question at 4 options, so
leave out the weakest candidates rather than padding. Anything unpicked is dropped. If no pick is
made, build from the source alone.

**Stop and wait for the picks.** Nothing beyond reading the source and the one search has been
spent yet.

### 5. Research fan-out
Parallel subagents dispatched **in a single message**, on a mid-tier model such as Sonnet (or a
small model such as Haiku for a prerequisite needing only a plain definition). Targets are exactly the
resources the user picked at Phase 4, one resource per agent. Each agent reports what its
resource says about the gap it was picked for, with locators. Add every picked resource to
`meta.sources` as `supplementary` and its full text to `sources.json`.

**Cap fetches per agent, not just output length.** Cumulative input across an agent's turns
dominates the cost — six fetches means every later turn re-reads everything fetched so far.

### 6. Author
On the session's most capable model. **Read `reference/authoring-rules.md` before writing any node.** Its opening
list is what Phase 7 fails the build on.

Three more earn special attention because they come from watching this tool actually fail a
reader, not from the literature (§6.17–6.19): **teach the axis, never the list**; **tell
confusable pairs apart in a sentence of their own**; and **when B modifies A, derive B from A
rather than listing them side by side**. Every place a real reader got stuck traced back to one
of those three.

**Quiz fields follow `meta.tutor`** (Quiz depth, below). `full`: `ask` and `askAnswer` on every
top-level P0 and P1 section, one `check` on every P0 idea. `light`: `ask` and `askAnswer` on the top-level
P0 sections only, the same checks. `off`: no `quiz` on any section; the verifier fails one that is left,
since the page would still show its quick check.

Two more come from the same source, a reader who found the pages too long and too dense: **length
follows need, never past 300 words** (§6.8; depth comes from more sections, not longer ones), and **the idea comes before
its name** (§6.5). Write each node in plain spoken English, as one engineer explains to another: the
smallest complete account first, then stop.

### 6b. Visuals (images `full` or `figures`)
Treat the explainer like a blog post: a picture beside every idea that has a shape. For each node,
in this order of preference:

1. **The paper's own figure** (`figures: [{src, alt, caption, credit, url}]`) when one shows the
   node's mechanism or result. Write a caption that says what to look at, not the paper's caption.
2. **Mermaid** (`diagram: {mermaid, alt}`) for any process, pipeline, loop or decision: most
   nodes. See authoring rules §9.7 for layout; it is drawn in the page from the CDN, themed from
   the page's tokens.
3. **A drawn SVG** (`diagram: {svg, alt}`) for anything quantitative or structural Mermaid cannot
   state: distributions, splits, ladders with measured values. Dispatch these to subagents in one
   message, two or three nodes each, with the brief in `reference/diagram-subagent.md`. They write
   `figures/<id>.svg` and `figures/<id>.alt.txt`; you wire them in.

Then **render every visual in the browser and look at it**, in both themes. Subagents cannot see
their own output. Measure each Mermaid diagram's natural size: over about 680 by 560px gets re-laid-out
(§9.7), since the column and height cap scale it down. With images `full`, the verifier warns `NO_VISUAL`
on any node without one.

### 7. Verify
```bash
node <base>/assets/verify.mjs <nodes.json> --source <source.txt>
```
Non-zero exit means fix and re-run. Never ship past it. Warnings are advisory; errors are not.

### 8. Ship
```bash
node <base>/assets/build.mjs <nodes.json> ~/explainers/<slug>
```
Output defaults to `~/explainers/<slug>`; use another folder if the user names one.
The build reads `sources.json` from beside `nodes.json` and warns if it is missing. Publish with
`capabilities: {"sample": {"images": true}, "db": {}, "user": {}}`: `sample` runs the chat, and `db`
with `user` keeps each reader's levels between devices (without them the browser keeps them). Open the local file, then publish the Artifact. Report both
locations.

**In a study pack** (a `registry.json` exists, made by studypack). When studypack briefs you with the
plan and the diagnostic results, its gates replace Phases 3 to 5: ask nothing, write those results
into `diagnostic`, keep the planned node ids, set `meta.tutor` to the quiz depth in the brief (the
registry's `tutor`; pack.py refuses a topic that differs), and build only your topic. A concept an earlier topic
introduces is declared as `"introducedBy": "<topic id>.html#<node id>"` and linked, not rewritten.
Add the page to the registry as an `explainer` item (id, title, dir, covers, why, and `order` in a
topic pack or `tier` in an exam pack) and do not publish it alone: studypack's
`scripts/pack.py <study> --skip-pdf` rebuilds the pack's one bundle artifact, so the hub and every
page's rail include it (a registry with `"publish": "pages"` instead publishes it on its own and
records its `url` and `slug`).

**Local sources.** A published page cannot open a file:// link, so the page names such a source
without linking it (a `[label](file://…)` citation shows as its label). In a study pack, upload the
files to the bundle artifact and relink with studypack's
`scripts/sources.py <study> relink` (see that skill), so each citation opens the exact slide.

**The tutor** follows `meta.tutor`. On a page built alone, `--tutor off` also hides it without
touching the quiz fields, leaving a chat that only answers questions; a rebuild without the flag
brings it back.

The page is the reference and the chat is how the reader studies. On "Quiz me" Claude asks one
question at a time, starting with the topic on screen, then the ticked ones, then the rest in page
order, then the rest of the pack. A question is about a top-level section with everything under it, and
Claude picks what to ask within that, knowing what it asked before. Where a pack's code notes are on
that section, the question may be about the code. Code decides what counts as a right answer's evidence, when a level moves
and what comes next; Claude grades one answer into JSON and words the next message. A wrong answer
gets a narrower question, the third miss an explanation and one re-test. The reader can skip, ask why
a question is asked, ask for an example or the answer, change the difficulty, or name a section, from
the menu beside the input or by typing it. Naming a child section, or its "Quiz me on this", gets one
question on that part. The same conversation takes the reader's own questions: they
are answered from the pack, never graded, and the tutor's question stays open.

Every top-level P0 or P1 main section has a level from 0 to 5, shown on the section, in the sidebar and
on the hub. The sections under it have none: an answer about one counts for the section above. The first
answer places it: right without help is level 2, partly right is 1. After that it rises after two right
answers, one of them without help; a failed review lowers it; 4 is confirmed. The quick check counts for at most one of the two, and a wrong pick before the first answer costs nothing. Typing
"save state" copies a block that restores in the page or after `/agent-studypack:socratic-tutor resume from:`
in Claude Code.

A topic is finished when all its sections with a level are at 4. After every third finished topic, and at
the end of the pack, a mixed review starts unannounced: about 5 questions across the topics finished since
the last one, each on one section and needing a second from another of those topics. At the end of the
pack the second may come from any topic; a one-topic pack has none. A miss lowers that one section and
the review goes on. Once nothing is below 4, "Quiz me" reviews the section asked about longest ago.

A pack's pages share one conversation, one tutor and one state. `scripts/pack.py` builds each topic with
`--pack <id>` and writes `pack.json`, `study.js` and `study.css` once for the bundle.

## Sharing

Published artifacts are private to the publisher. Pages embed the full text of their sources
(`sources.json`) so the chat can read them, and many papers' licences do not allow redistributing
full text. Before sharing a page publicly, rebuild without `sources.json` (move it aside and rerun
the build; the build warns and the chat falls back to section text), or share only pages whose
sources are openly licensed. Viewers not signed in to Claude will not get the chat.

## Depth dial

| | Umbrellas | Detail sections under each | Tree | Resources offered | Adds | Approx cost |
|---|---|---|---|---|---|---|
| **quick** (default) | 4–8 | 0–2 | ≤2 levels | 2–4 | core mechanism only | ~$1.50–2 with no picks |
| **standard** | 4–8 | 2–4 | ≤3 levels | ≤8 | results, limitations | ~$4.50–6 with 3–5 picks |
| **deep** | 4–8 | 3–6 | ≤4 levels | ≤12 | extensions, open questions, related work | ~$10–12 with ~10 picks |

An umbrella is a top-level P0 or P1 main section, the thing the reader is leveled on (authoring rules
§7.7). Depth adds detail under the umbrellas, never more of them and never longer sections: 300 words
each at every depth. Background sections come on top of these counts.

Each pick adds or removes about $1. The costs were estimated for about 8, 15 and 25 sections in total; a
bigger plan costs more.

Depth 4 is the documented degradation point, so reach it only where the subject genuinely
branches. Below the umbrellas, breadth is cheap and depth is expensive: a level with 10–20 items is fine
to read. The cap of 8 is on what gets a level, not on the number of sections.

## Quiz depth

How much of the topic the tutor quizzes. It is chosen once (Phase 3a, or studypack's pack options) and
kept in `meta.tutor`; it decides which sections carry quiz fields and which have a level.

| | What is quizzed and leveled | Quiz fields written | Build cost | The reader's side |
|---|---|---|---|---|
| **off** | nothing; the chat only answers questions | none | about 10% under the depth table | none |
| **light** | the top-level P0 sections, usually 2 to 4 | `ask`, `askAnswer` on those; a `check` on every P0 idea | about 5% under | about 5 right answers per quizzed section to confirm it |
| **full** (default) | every top-level P0 and P1 section, 4 to 8 | `ask`, `askAnswer` on those; a `check` on every P0 idea | the depth table's figure | the same per section, on about twice the sections |

Quiz fields are a small part of what a topic costs to write, so depth changes the build little. What it
changes is the reader's side: live quizzing runs on their own Claude usage, two model calls per answer,
and never on the build. In `light` a top-level P1 section has no level; the tutor still asks about it
when the reader names it. The percentages are estimates, not measurements.

## Node schema

`nodes.json` is the only thing generation produces; `build.mjs` injects it into the template.

```jsonc
{
  "meta": {
    "title", "slug", "generatedAt", "depth", "images": "full | figures | none",
    "tutor": "off | light | full",   // quiz depth; full when absent
    "claimSummary": "5 sentences: what this claims, and whether it held up",
    "sources": [{ "label", "url", "kind": "primary|supplementary" }],
    "oversimplifications": [{ "declaredIn", "correctedIn", "what" }]
  },
  "diagnostic": {
    "items":   [{ "statement", "truth": true, "concept" }],
    "results": [{ "concept", "known": false }]
  },
  "concepts": { "<concept-id>": { "introducedBy": "<node-id>" } },   // or "<other-topic>.html#<node-id>" in a pack
  "nodes": [{
    "id", "title",
    "kind": "background | main",
    "priority": 0,             // 0 main line, 1 supporting, 2 supplemental (folded, no level)
    "role": "idea | example | problem | derivation | result",   // idea when absent; when to add others: §6.8
    "parent": "<node-id>|null",   // null under main with P0 or P1: a skill with a level (§7.7)
    "order": 7,
    "hook": "one sentence: why this node exists at all",
    "assumes": ["<concept-id>"],
    "spiral": { "intuition": "…", "concrete": "…", "formal": "…" },  // formal: P0 and P1 ideas; concrete: not for a problem
    "solution": "…",           // problems only, behind "Show solution"
    "wrongTurn": { "belief": "If you're thinking X here…", "correction": "…why that's wrong" },  // P0 and P1 ideas; optional elsewhere
    // at most 300 words of intuition + concrete + wrongTurn; formal 250 and solution 300 on their own (§6.8)
    "diagram": { "svg" | "mermaid", "alt", "cueCount": 7, "kind": "onion|dataflow|comparison|result" },
    //   five or more parts → "steps": [{ "svg" | "mermaid", "alt", "caption" }], each a redraw adding one part (§9.9)
    "figures": [{ "src": "figures/x.png", "alt", "caption", "credit", "url" }],  // inlined by the build
    "supports": [0, 2],        // top-level P0: the claimSummary sentences that rest on this section (§7.7)
    "quiz": {
      "ask": "one open question for the tutor to build from",        // top-level P0 and P1 (light: P0 only; off: no quiz); optional elsewhere
      "askAnswer": "the author's one-sentence model answer",
      "check": [{ "type": "mcq | tf", "stem", "options": [{ "text", "correct", "why" }] }]   // P0: exactly one; every option has a why
    },
    "caveats": "what could not be verified, in plain sentences",  // optional; shown collapsed, small and grey (§6.22)
    "sources": [{ "label", "url", "locator": "§3.2.1", "passage": "the source's own words" }]
    // numbered on the page, opened in a popover; also cite inline as [title](url) (§6.21). passage is optional and must be verbatim
  }]
}
```

Documents in the old schema (`prereq`, `core`, `extension`, `central`, `mcq`, `selfExplain`) are mapped
when they are verified or built, so an old explainer rebuilds without editing.

Each sidebar section carries a tick the reader sets when they have read it and think they get it. It
is their own judgement: it tells the tutor what is fair to ask first and never moves a level. The
sidebar shows **Background**, then **Main**, with P2 sections folded under "Supplemental". Background
exists only because the reader missed a diagnostic item; as its own group they can skip it if the
check was wrong about them.

## Where to look

- `reference/authoring-rules.md` — what to write and what never to write. Read before Phase 6.
- `reference/evidence.md` — how much each rule is worth, and which popular claims are hollow.
- `reference/diagram-subagent.md` — the brief for subagents drawing SVG diagrams (Phase 6b).
- `docs/2026-09-16-research-explainer-design.md`: the argument behind the page, superseded where they
  differ by `<base>/../../docs/2026-12-23-topic-pack-design.md`.
