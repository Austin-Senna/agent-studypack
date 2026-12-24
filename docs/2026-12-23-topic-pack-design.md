# Topic packs: tutor-led study for any topic

2026-12-23. Target version 3.0.0.

## Intent

Today the plugin is built around exam prep, and its explainer pages are meant to be read top to
bottom. In practice Austin does not read them: they are too shallow. What worked was being
questioned by the Socratic tutor with a second tab open on the background chapters and by-part code
notes, looking up the logic the question was about.

So the roles flip. The tutor is the main way to study. Pages are reference material written to be
looked up: a personalised background, sections in learning order, and concrete material (code,
derivations, worked problems) where the idea has some. This works for any topic, with or without
an exam.

First real use: a hypervisor pack from three papers (KVM/ARM ASPLOS 2014, BlackBox OSDI 2022, the
OSDI 2022 CCA paper), with heavy OS prerequisites and KVM/ARM code from the Linux tree as the
reference implementation.

## Goals

1. `studypack` builds a pack for any topic. Its first question is "preparing for an exam, or
   learning a topic?".
2. A pack is an ordered list of topics, learnable in sequence. Each topic is one page with its own
   Background group (personalised) and Main group, and may have code notes paired with it.
3. Sections carry a priority: P0 main line, P1 supporting, P2 supplemental.
4. Depth comes from more sections, not longer ones. The cap is 300 words per section.
5. One chat sits on the right of every page in the pack. The tutor lives there, can ask about
   anything in the pack, can be asked anything, can be steered, and takes pasted images.
6. Quizzes are low commitment: multiple choice or true/false, with a reason shown for every option.
7. Every section has a level from 0 to 5 that the tutor sets, shown on the page and rolled up on
   the hub, like the skill maps in Austin's saved tutor states. A tick is the reader's own "read
   it, think I get it"; the tutor is the one that confirms.
8. `research-explainer` is renamed `topic-explainer`.

## Non-goals

- Changing the tutor's teaching method (one question at a time, narrower question after a miss,
  levels 0 to 5, two checks to raise). Only what it asks about and where it lives change.
- Changing mock exams, the cheatsheet, oral prep, or by-homework code notes. Exam packs keep them.
- Code inside topic-explainer sections. Code lives in a paired code-explainer notes page.
- Re-recording the README demo. That follows once the hypervisor pack exists.

## Anti-goals

- Forcing a worked example or a problem onto a section that has nothing to work through.
- Getting depth back by lifting the word cap. The cap came from a real reader finding pages too
  dense.
- A tutor that keeps asking about things the reader has marked as understood.
- One artifact per page. The pack stays one bundle.

## Approaches

**A. Grow the explainer into the whole pack.** One `nodes.json`, parts as subpages. Simple, but
three papers plus background in one authoring pass is too much, the tutor's context has to fit the
64 KiB sampling cap, and there is nowhere for a reference implementation.

**B. Generalise `studypack` (chosen).** A pack is an ordered list of topic pages built in parallel,
with code notes paired where there is code. Reuses the bundle, hub, rail and ticks. Cost: tutor
levels must be shared across pages.

**C. A new skill.** Dropped: it would duplicate the bundle and verify pipeline.

Austin picked B: studypack becomes the general front door over topic-explainer and code-explainer;
a topic may have code but does not need it.

## Design

### 1. Rename

`skills/research-explainer` becomes `skills/topic-explainer`: directory, skill name, description,
every reference in the other skills, scripts, README and plugin.json. Trigger phrases stay
("explain this paper", "help me learn X"). The browser storage prefix changes with it; on load the
page reads the old key once if the new one is empty, so existing pages keep their state after a
rebuild.

### 2. Node schema (topic-explainer)

Changed fields only:

```jsonc
{
  "kind": "background | main",          // was prereq | core | extension
  "priority": 0,                        // 0 | 1 | 2; replaces "central" and "extension"
  "role": "idea | example | problem | derivation | result",   // optional, default "idea"
  "solution": "…",                      // role "problem" only; shown behind a reveal
  "sources": [{ "label", "url", "locator", "passage" }],   // "passage" is new and optional: the source's own words
  "quiz": {
    "check": [{ "type": "mcq | tf", "stem", "options": [{ "text", "correct", "why" }] }],
    "ask": "an open question the tutor can start from",
    "askAnswer": "the author's model answer"
  }
}
```

- A **tracked** section is a P0 or P1 main node with role "idea". Tracked sections have a tutor
  level and must carry `quiz.ask` and `askAnswer`; the verifier fails one without them. P0 ones
  also need `supports` (a `claimSummary` sentence depends on it) and a `quiz.check`. Other
  sections may carry a `quiz` but need not.
- A "problem" puts its statement in `spiral.intuition`; `spiral.concrete` is optional for that
  role.
- Removed: `central`, `quiz.mcq`, `quiz.selfExplain`, `quiz.selfExplainAnswer`, `quiz.predict`.
  `ask` and `askAnswer` take over from the last three.
- `role` is the author's choice. The verifier never requires an example or problem. Authoring rule:
  add one as a child section when the idea has a mechanism to trace or a calculation to do, and
  only then.
- Word cap: 300 for every section, counted as today (intuition, concrete and wrongTurn; `formal`
  keeps its separate 250 under Details; a problem's solution counts separately, also 300). It
  stays a verifier warning, not an error, so old documents still build. The code today says
  220/220/300 while the docs say 150/200/350; both become 300.
- **References, not quotes in the text.** A citation shows as a small number, `[1]`, numbered per
  page. Clicking it opens a popover with the source's label, where in it (`locator`), the
  `passage` when the author gave one, and a link (to the slide or page in a pack with sources).
  Nothing is quoted inline. `passage` is copied verbatim; the verifier fails one it cannot find in
  the source text.
- `formal` and `wrongTurn` are for P0 and P1 main nodes; optional elsewhere.
- For a `tf` check, options are exactly True and False, each with a `why`.
- The build accepts an old document by mapping it once on read: `prereq` to background;
  `core` + `central` to P0; other `core` to P1; `extension` to P2; `mcq` to `check`;
  `selfExplain`/`selfExplainAnswer` to `ask`/`askAnswer`. `predict` is dropped.

### 3. The page

```
┌ sidebar ────────────────┐ ┌ section ─────────────────┐ ┌ chat ──────────┐
│ Topic 2   ▓▓▓▓▓▓░░  62% │ │ 2.1 Stage-2 translation  │ │ [Tutor] [Ask]  │
│ Background        3/4   │ │ P0                       │ │                │
│  ✓ Page tables          │ │ …                        │ │ Q: what traps  │
│  ✓ Privilege levels     │ │ 2.2 Worked example  P0   │ │ when the guest │
│ Main              6/14  │ │ 2.3 Problem         P1   │ │ writes TTBR?   │
│  ✓ 1 Trap, emulate  4/5 │ │   [show solution]        │ │                │
│  ✓ 2 Split-mode     3/5 │ │ ▸ 2.4 Derivation    P2   │ │ > …            │
│    3 World switch   1/5 │ │                          │ │ skip · ask me  │
│ Quick check       0/5   │ │                          │ │ about…         │
└─────────────────────────┘ └──────────────────────────┘ └────────────────┘
```

- Sidebar groups: Background, Main, Quick check. "Going further" is gone.
- Each section shows its priority and, when not "idea", its role.
- Every tracked section shows its level, `3/5`, beside its title in the sidebar and on the section
  itself, using the tutor's names for the levels. Level 4 is the target and shows as confirmed.
  The page bar is the share of tracked sections at 4 or above; the hub shows the same per topic and
  for the pack. This is the skill map; "show progress" in the chat prints it too.
- The tick is separate and the reader's own: "read it, think I get it". It never changes a level.
- P2 sections sit collapsed under "supplemental" at the end of each group.
- Quick check: one block at the end of the page, never gating anything. One question per P0 main
  section that has a `check`. After the reader picks, every option shows its reason, right and
  wrong alike. Answers are saved; the block shows its own count.
- Gone from the page: quiz-time blocks after big sections, prediction questions in place of a
  section body, the in-page essay question.
- Build flag: `--tutor on|off` (default on). `first` and `checkpoints` are removed.

### 4. Tutor in the chat

One chat for the whole pack, on the right of every page in the bundle (hub, topic pages, code
notes, mocks, sources), collapsible and resizable. The conversation and tutor state are stored
under the pack's key, so the same conversation continues as the reader moves between pages. It
knows which page and section is open and starts there, but can ask or be asked about anything in
the pack. A topic-explainer page built alone gets the same panel over its one page.

It has two modes, Tutor and Ask, in one conversation. Tutor is the default when sampling is
available; without it the panel hides as today.

**Reaching the pack.** The model does not get the pack in its prompt. `sample` takes page
functions as `tools`, so the chat gives it: `list_pack()` (topics, sections with priority, levels,
ticks), `read_section(page, id)`, `read_code(notes page, function)`, `search_sources(query)`.
`pack.py` writes one `pack.json` into the bundle holding every topic's nodes and the code notes'
functions, fetched by the panel on first use. This is how the tutor asks about code, and why
pack size stops being a context problem. A call with tools is one round of sampling, so grading
still returns the small verdict the code acts on.

**Where the state lives.** Levels, the tutor's notes on the reader, the recall list, ticks and the
conversation are saved per person in the artifact's `db` (declare `db` and `user`; the reader's
private path `data/users/<id>/`), so they follow the reader from laptop to phone and survive
cleared browser data. One document per topic plus one for the conversation, since a write replaces
the whole document. The browser's local storage is the fallback when `db` is unavailable (a local
file, a signed-out viewer) and the first paint while `db` loads. Today everything is local storage
only. Save state stays as the export to a file or the terminal.

**More than text.** Declare `{sample: {images: true}}`. The reader can paste, drop or attach
images (a screenshot of a figure, a photo of handwritten working); they go with that message when
`sample.limits()` allows images, and the attach control hides when it does not. Images are sent
with the message they were attached to and not kept in stored history.

**Tutor rules.**

- Decisions stay in code (`lib/tutor.js`), wording and grading stay with the model, as now.
- It asks about P0 and P1 sections alike; both are levelled. Within a topic, P0 before P1. P2 only
  when the reader asks.
- What it asks next, among tracked sections below level 4: first the ones the reader has ticked
  (read, so fair to ask), in pack order; then the rest in pack order. So ticking as you read is how
  you tell it what you are ready for, and it never needs a tick to proceed.
- It leaves a section after one right unprompted answer, or after it has had to give the answer;
  either way the section returns through spaced review until it reaches 4.
- Only the tutor confirms. Reaching level 4 marks the section confirmed; the reader's tick is
  never set or cleared by the tutor. A ticked section that keeps missing shows the gap plainly:
  ticked, `2/5`.
- The final assessment starts once every P0 tracked section is at 4.
- Its first question on a section starts from `quiz.ask`; `askAnswer`, `wrongTurn` and the
  section's children (example, problem) are its material.
- Steering, available as buttons and as typed text: **skip** (move on, no evidence recorded),
  **ask me about…** (jump to a named section, any priority), **why this question** (it says which
  section and claim the question serves), **show me an example** (one worked example, then a
  re-test), plus the existing harder, easier, just tell me, show progress, save state. The grading call returns an intent alongside its
  verdict (`answer | skip | redirect:<node id>`), and the code acts on it.
- It grades against `askAnswer`, the section and the real code, read through its tools, never
  from its own recollection. Replies stay short.
- Its notes on the reader (background from the diagnostic, current focus, sticking points and
  misconceptions) are one visible, editable block in the panel, kept with the pack state and sent
  with every call.
- Background sections are never quizzed unprompted. If the reader misses a question whose section
  `assumes` a background concept, the tutor names that background section as the place to reread.
- A quick-check answer counts as a page signal with the same ceiling as today's mcq.
- Levels and the skill map cover tracked sections. Target level stays 4; 5 needs an edge case and
  a teach-back, as today.
- **Save state** produces what Austin's saved states hold (`projects/ds/study/oral/*_tutor_state.md`):
  the skill map with a note beside each level, misconceptions to re-ask with their section or
  code locator, what was not drilled, and what is next. It pastes into the socratic-tutor skill,
  and a pasted block restores the panel.
- **Recall list**: every question the tutor asked, with the model answer it graded against, kept
  per topic and shown as its own view in the panel, for a cold reread before an exam.
- Levels and section ticks are for topic pages. Code notes, mocks and the cheatsheet keep their
  single page tick, which the hub shows beside the topic's level bar.

"Page order" above means pack order: topics by `order`, then sections within each. The tutor
starts on the open page and, when it reviews or moves to another topic, links the reader there.
The panel is one shared script and stylesheet that `pack.py` adds to every bundle page, the way it
adds the course rail today; topic-explainer's own chat code moves into it.

### 5. studypack

Step 0, before the scan, one question: **exam or topic?**

**Exam.** The existing flow. The exam gate also asks what the user knows about the exam beyond
format and date: the topics it covers, and any lecture notes or guidance from the instructor.
Deliverables unchanged: mocks, by-homework notes (background and code), cheatsheet, explainers
tiered by exam evidence.

**Topic.**
1. Sources: papers, URLs, a folder, or a bare topic (topic-explainer's search and pick). The user
   confirms the set. Ask whether there is code to read alongside (a repo of theirs, or a reference
   implementation the sources name); never clone or pick one unasked.
2. Diagnostic: topic-explainer's Phase 3, run once for the whole pack. Its results go to every
   topic builder.
3. Plan and cost gate: the ordered topic list, each topic one line saying what it explains, its
   sections with P levels, which topics get paired code notes, the proposed resources, and the
   cost. Stop for a yes. Order is learning order: a topic never assumes a later one.
4. Build: one subagent per topic page (topic-explainer, verify gate included), one for code notes
   when there is code. Each builder gets the full ordered plan and the diagnostic results.
5. Link, publish, QA, hand off: as today, one bundle.

Background across topics: each topic page carries the background sections its own sections
`assume` and the reader did not show they know. A concept already covered by an earlier topic's
background is not rewritten; the later page links to it (`<page>.html#<node id>`).

Code notes for a reference implementation use code-explainer as is: full functions verbatim, never
edited. Third-party code is cited with repo, path and commit, and its licence is checked before the
pack is shared, like source text today.

Registry:

```jsonc
{
  "mode": "exam | topic",         // default "exam", so existing registries are unchanged
  "items": [{ "id", "kind": "explainer", "order": 3, "title", "covers", "why", "dir" }]
}
```

In topic mode items have `order` and no `tier`. The hub lists topics in order with their paired
code notes beside them, and each row shows the topic's level bar (share of tracked sections at 4)
read from the shared storage (`pack.py` writes each page's section totals into the hub). The course rail follows the same order.
Exam mode keeps tiers and gains the same per-row progress.

### 6. socratic-tutor skill

Study-pack mode reads `priority` in place of `central`: tracked sections (P0 and P1) are the
subskills, P0 first within a topic, P2 on request. Uses `quiz.ask`, `askAnswer`, `check` (turned into open
questions) and `wrongTurn`. In a topic pack it follows `order`; in an exam pack, tiers. "skip" and
"ask me about X" join the command list.

### 7. Docs

`topic-explainer/SKILL.md`, `authoring-rules.md` and the README updated for all of the above. The
2026-09-16 design doc stays as history with a pointer to this one.

## Build order

1. Rename, schema, verifier, page, and the pack-wide chat panel with `pack.json`. This is the
   arena run (see "For the arena").
2. studypack topic mode (exam-or-topic question, registry `mode` and `order`), hub progress.
3. socratic-tutor skill and docs.
4. The hypervisor pack, as the acceptance test. Then the README recording.

## Done when

- `node --test` and `test_pack.py` pass, with tests covering: priority and role validation, the
  old-document mapping, quick-check rendering with reasons, progress counts, tutor next-question
  order, skip and redirect, shared state across two pages.
- An existing explainer (`~/explainers/work/agentic-world-modeling`) rebuilds from its old
  `nodes.json` and works.
- The hypervisor pack builds as one bundle, and Austin can study topic 3 with the tutor reviewing
  topic 1.

## Left to the builder

- Module layout inside `assets/lib`, CSS, and how the old storage key is read.
- The shape of `pack.json` and the tools' return sizes (keep each result small; `sample` has a
  64 KiB prompt cap).
- Wording of buttons, labels and the studypack questions (plain words, per the existing gate rule).
- How the hub reads progress (it already listens for `sp-ticks`).

## Calls Claude made (not yet confirmed by Austin)

1. Code stays in a paired code notes page, not inside topic sections.
2. One 300-word cap for all sections, replacing 150/200/350.
3. Prediction questions no longer gate a section body; the tutor opens with the question instead.
   This revisits the November choice of predict-first, because a page used as reference should not
   hide its content.
4. Ticked sections are asked first, since the reader has read them.
5. Quick check is one block per page, one question per P0 section.
6. P0 is tied to the claim summary (`supports` required).
7. The arena run covers build step 1 only.
8. Only "idea" sections are tracked by the tutor; examples and problems are its material.
9. The tutor leaves a section after one right answer and brings it back by review, instead of
   staying until level 4.
10. The word cap stays a warning.
11. Work is based on `bundle-publish`, which is 5 commits ahead of `main` and unmerged.
13. Tutor state is saved per person in the artifact's `db`, with local storage as the fallback.
12. The chat reaches the pack through tools rather than a prompt digest, which is what lets it be
    pack-wide and ask about code.

## Why, from the research

A research pass on 2026-12-23 (LLM tutor trials, learning science, how skilled self-learners work)
is behind five things in the design above. Several numbers came from write-ups, not the papers;
treat them as direction.

1. **Grounded grading.** In the Penn high-school maths trial a hint-only tutor merely avoided the
   harm of unrestricted chat; the Harvard physics tutor that beat active learning was given the
   correct solutions and kept replies short.
2. **References with the passage.** Generic generation gives "a standard textbook treatment",
   which is the shallowness complaint. The fix people report is keeping the source's own words one
   click away. Austin ruled out quoting inline as annoying, hence the popover.
3. **Examples on a miss**, not everywhere: support that helps a novice stops helping with skill.
4. **Levels from the tutor, not ticks.** People reliably feel they learned more than they did.
5. **Steering and visible notes.** Skilled users steer hard and keep a persistent learner file.

Unproven, and kept because Austin's own experience supports them: image input, reasons on every
quiz option, and a personalised generated background per topic (which cuts against the "lens over
the source" argument). The arena and the hypervisor pack are the test.

**Attribution.** `skills/socratic-tutor/SKILL.md` is adapted from
`github.com/janestreet/agent_skills` (MIT). Their copyright and licence notice is in
`skills/socratic-tutor/LICENSE-janestreet.md`, and the README and the skill credit it.

## For the arena

Austin's instruction: his suggestions are suggestions, not final. Fixed for every runner: the
intent, the goals, the anti-goals, one bundle, the pack-wide chat with image input, and the
existing tutor method. Everything under "Calls Claude made" is a default a runner may replace if
it can say why its version serves the intent better; it must list each departure. The places
where different answers are most worth comparing:

- what a section looks like when it is looked up rather than read (roles, priority display, how
  P2 is tucked away)
- how the tutor decides what to ask and how the reader steers it
- how levels are displayed on a section, in the sidebar, on the hub and in the chat. Austin named
  this as the thing he most wants done well: it should read like a level-up system (3/5, 4/5),
  clear at a glance, and satisfying when a level moves
- what the quick check looks like

Each runner demonstrates on the same input: `~/explainers/work/agentic-world-modeling` rebuilt as
a two-topic pack with a hub, so the variants can be opened side by side.

## After the arena (2026-12-23)

Three runners built step 1. The Opus candidate is the base (`arena/topic-opus`); this branch,
`topic-packs`, adds grafts from the other two and Austin's calls after trying the live demos. Where
this section and the design above disagree, this section wins.

- **One chat, no Tutor and Ask tabs.** The grader classifies each message (answer, skip, redirect,
  or a question of the reader's own). A question is answered from the pack, records nothing, and
  the open question is restated.
- **No visible Notes, Recall or Save state.** The notes and recall list are still kept and the
  notes still go with each call. Typed "save state" and "show progress" work.
- **Steering is one menu** beside the input, not a row of chips. No suggestion chips.
- **No text that explains the interface**, anywhere.
- **Hub levels:** per topic, a chip per umbrella reading `3/5`, one bar that fills toward
  the target, and a percentage; the same bar for the pack. A topic opens to one named row per
  umbrella. No tick-based progress display.
- **Levels are on umbrellas.** A skill is a top-level P0 or P1 main section, 4 to 8 a topic. Everything
  under it is its material and has no level. A question is about the umbrella as a whole: the model picks
  what to ask, sees the P0 and P1 sections under it, and is told what it asked before. Naming a child
  section gets one question on that part and credits the umbrella. Umbrellas are asked in page order, not
  P0 first. Why: with a level on every P0 and P1 idea a
  ten-topic pack had 60 to 100, and one question per small section made narrow questions.
- **Code is asked about under its umbrella and has no levels of its own.** `pack.json` credits each code
  notes section to the umbrella its part links to. A question or a grade on that umbrella gets a list of
  the code (name, file and line), and Claude reads a function when it wants one. "Quiz me" on a notes page
  starts on the umbrella of the section in view.
- **Page ticks live on the hub**, a circle before each name. The rail's page list shows them and cannot change them.
- **The first answer on an umbrella places it.** Right without help is level 2, partly right is 1, wrong
  leaves it at 0. An umbrella the diagnostic put at 2 is not placed again. So confirming one takes five
  right answers from cold (one to place, two each for 3 and 4) and four after the diagnostic, not eight.
  A wrong quick-check pick before that first answer does not block it.
- **Mixed reviews replace the final assessment.** When a third topic has finished (all its umbrellas at 4)
  since the last mixed review, or the whole pack has, about 5 questions follow unannounced. They are spread
  across those topics, and each needs its target umbrella and one from another topic. At the end of the
  pack that second one may come from any topic, so a last topic on its own is still mixed. A miss lowers the
  target one level and the review goes on. Why: a final that asks about each skill again repeats what the
  leveling questions did, 40 to 80 in a row for ten topics; what is worth testing later is whether the
  skills hold up mixed together and not expected.
- **A complete pack goes on as spaced review.** "Quiz me", and every question after it, is a review of the
  umbrella asked about longest ago, so a miss lowers its level.
- **"Ask me about X" is never a dead end.** When no title matches, the model names the section that covers
  it. When none does but the sources do, the tutor offers a skill of the reader's own: a title, what it
  would cover, and about how many questions it takes. Only a yes creates it. It levels like an umbrella and
  is asked from the sources, only when the reader names it. The hub and Progress list it under "Your own".
  "Quiz me", reviews, topic completion and the pack's bar leave it out.
- **Bars move on every level-up** (fill is `sum(min(level, 4)) / 4n`), and the fourth pip is ringed.
- **One theme for the pack**, kept in the synced state, with the button on every page.
- **State sync** stamps each section's level separately and merges, so two devices never overwrite
  each other.
- Verified on claude.ai: real grading, tool calls, `pack.json`, and per-person `db` sync. The
  terminal can read a reader's state with `db_list` on `data/users/<id>`, so the socratic-tutor
  skill can resume from the page without a pasted block.

## Other harnesses (after this branch lands)

One repo, not a copy. The skills move to tool-neutral wording with a short map per harness, and
the repo gains the manifests Gemini CLI and Antigravity read; Codex and Cursor load the same skill
folders. For the page outside claude.ai the target is the chat apps' own canvas, not API keys, a
local server or Firebase (Austin ruled those out as too much engineering): the skill carries a
reference page and a spec, and the assistant builds the page in its canvas. Per Google's help
pages a Gemini Canvas app can call Gemini from its own code and gets a private Firestore per
user; tool calling there, and hosting our built bundle unchanged, are unverified.

The skill ships the working parts, not a description of them: the page shell, the styles, and the
script whose functions draw every piece (a section, a quick-check question, references, levels,
the hub rows, the chat panel). Those functions run in the browser, and building a page only drops
the styles, the script and the content file into marked slots. So on any harness the assistant
writes the content file and small pieces (a diagram, a captured figure) and never the interface.
The open question is getting the script into a canvas untouched, about 140 KB of it; if the
assistant has to retype it, it will not survive. A single-file build and a swap-in part each for
"ask the model" and "save state" are the new code this needs.
