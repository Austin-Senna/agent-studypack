---
name: studypack
description: The front door for building a study pack, for an exam or for any topic. For an exam, point it at a course folder (slides, homework repos, specs, past exams) and it inventories the sources, asks for what is missing, and builds code notes, explainers, mock exams and a cheatsheet. For a topic, give it papers, URLs, a folder or just the subject and it builds an ordered set of topic pages, with code notes beside them where there is code to read. Either way it plans the pages with a cost gate and publishes one linked hub with a tutor on every page. Re-run it to add only what is new. Use whenever the user wants to study for an exam, final, midterm, quiz or oral code review, says "make me a study pack on X", "study hub", "prep for my final" or "help me learn X in depth", wants to learn from several papers together, or asks to add material to an existing pack. For one page on one paper or idea, use topic-explainer.
---

# Study pack: sources in, one hub out

Three skills do the work; this one decides what to run and in what order, and stops to ask the user
where their answer changes the result.

| Skill | Builds |
|---|---|
| `topic-explainer` | one page per topic: the reference the tutor asks from |
| `code-explainer` | code notes; for an exam also the cheatsheet, mock exams with solutions, oral prep |
| `socratic-tutor` | the same tutoring in the terminal, from what was built |

`<base>` below is this skill's base directory: its `scripts/` hold the pipeline (scan, registry,
hub, rail, sources, bundle, pack). code-explainer's `topdf.py` and topic-explainer's build are
called from `pack.py`; you never run them by hand for a pack.

## 0. Exam or topic?

Ask one question before anything else, unless the request already answers it: **are you preparing for
an exam, or learning a topic?** Exam: do steps 1E to 3E. Topic: 1T to 3T. Both then share steps 4 to 6.
An existing `registry.json` has answered it in `mode` (absent means exam).

## Pack options: asked in every pack

Two choices change what is built and what it costs, so the user makes them before the plan. Ask both in
one AskUserQuestion call, each option with its cost in the description. Record the answers in
`registry.json`; a re-run reads them there and asks neither again.

1. **Code notes?** Ask when there is code to read: a code tree scan.py found, a repo the user named, or
   a reference implementation a source names (say which). Options:
   - "Yes, with code notes": code-explainer annotates the code beside the topics it implements. Cost:
     about one standard topic page (~$4.50 to 6) per homework, or per group of files one topic
     implements. Give the count when the code has been scanned; before that, give the per-page figure
     and say it grows with the codebase.
   - "No, concepts only": no code pages. In an exam pack this also drops the cheatsheet and the coding
     mocks, which are built from the code; say so in the option.

   With no code anywhere, skip the question and say the pack has no code notes. Never clone or pick a
   repo unasked; after a yes for third-party code, clone it under `<study>/code/` and note the commit.
   Record the answer as `"code": "<repo path or url>"` or `"code": "none"`.
2. **Quizzing?** Whether the tutor quizzes on the sections, and how much. Three options, no more:

   | Option | What is quizzed | Build cost | The reader's side |
   |---|---|---|---|
   | "No quizzing" (`off`) | nothing; the chat only answers questions | about 10% under the plan's figure | none |
   | "Light: core sections only" (`light`) | each topic's P0 top-level sections, usually 2 to 4 | about 5% under | about 5 right answers per quizzed section to confirm it |
   | "Full: every main section" (`full`) | every P0 and P1 top-level section, 4 to 8 a topic | the plan's figure | the same per section, on twice the sections |

   The plan's figure does not exist yet when this is asked, so put dollars in each option from
   topic-explainer's depth table: on a standard topic (~$4.50 to 6), `off` saves about $0.50 and `light`
   about $0.25. Say in the question that live quizzing runs on the reader's own Claude usage (two model
   calls per answer), not on the build. A section that is not quizzed has no level. Put first, marked
   recommended, `light` for a topic the user wants to know about and `full` for an exam. Record the
   answer as the top-level `"tutor": "off" | "light" | "full"`; a registry without the key is `full`.

## Exam

### 1E. Scan (no questions yet)

```
python3 <base>/scripts/scan.py <course folder> [--study <study dir>]
```

It classifies every document (slides, exam, spec, reading, other), finds the code trees (git repos
with source), writes `<study>/inventory.json`, and lists gaps: no exams, holes in slide numbering,
code without a spec. With an existing `registry.json` it lists only sources no page uses yet: that
is a re-run, and the plan covers just those.

Read what it found before asking anything. Open a sample of each kind (first pages of a deck, the
exam's question types, each spec's part list): the plan depends on what is inside, not on names.

### 2E. Sources and exam gate

Show the inventory in a few lines (counts per kind, the code repos, anything it could not classify),
then ask, in one AskUserQuestion call, only what you cannot settle yourself:

1. **Missing sources**, the real gaps from scan.py, with concrete options, e.g. for no
   exam: "I'll paste a link or path", "There is none: tier by lecture emphasis", "Skip mocks".
2. **More sources?** "Anything else to include?": options "Course website or syllabus URL",
   "More files (I'll give paths)", "Lecture recordings or notes", "No, this is everything".
3. **The exam**: format (paper, open-book, coding, conceptual, oral code review) and date, if the
   spec or syllabus does not already say. The format decides the deliverables.
4. **What do you know about what it covers?** The topics named so far, lecture notes, anything the
   instructor said to focus on or skip. This is evidence for the tiers.

Never invent a missing source. If the user has none, say what that costs (tiers from emphasis, not
from exam evidence) and continue.

Then ask the pack options above, in a second call: the first already has four questions.

### 3E. Plan and cost gate

Propose the pack as a short table and stop for a yes:

- **Tiers.** Priority 1 is what past or sample exams visibly test, or what the instructor said is on
  it; priority 2 is the rest. Nothing is dropped. Name the evidence for each tier-1 topic (exam
  question, rubric line, the instructor's words).
- **Pages.** One explainer per lecture topic group (usually 1-2 decks each), and conceptual mocks with
  solutions if the exam format calls for them. Only when the registry's `code` names a repo: code notes
  per homework, paired with the explainer it implements, the cheatsheet, coding mocks, and oral prep if
  the format calls for it. With `"code": "none"` the plan lists none of those and says so in one line.
- **Cost.** Explainers dominate: each reads its decks and writes ~8-15 sections. Say roughly how many
  pages, and that independent pages build in parallel subagents. Give the total for the options chosen,
  and one line each for what code notes and the quiz depth add to it or take off it.

## Topic

### 1T. Sources

Take papers, URLs, a folder (run scan.py on it and ignore its exam, slide and spec gaps) or a bare
topic (topic-explainer's search, the user picks). Then one AskUserQuestion call:

1. **The source set**: print it and let the user add or drop.
2. **Code notes?** and 3. **Quizzing?**: the pack options above. For code notes, name the candidates:
   a repo of theirs, the reference implementation a source names, none.

Resolve each source once, as topic-explainer's Phase 1 says, and save its `sources.json` entry
(`label`, `url`, `text`) under `<study>/texts/`. Builders copy those entries unchanged, so the pack
stores a source two topics share only once.

### 2T. One diagnostic for the pack

Skim all the sources (topic-explainer Phase 2), list the prerequisites across them, and run Phase 3
once: experience, depth, images, then the statements. The results apply to every topic.

### 3T. Plan and cost gate

Print the plan in plain words and stop for a yes:

- **Topics in learning order**, one line each saying what it explains. A topic never assumes a later one.
- **Skills** under each topic: its 4 to 8 top-level main sections, which are what the reader will level
  (topic-explainer, authoring rules §7.7). Leave the sections under them out of what you show, but keep
  them with their P0, P1 or P2 in the plan the builders get.
- **Background, written once.** The first topic that needs a concept the user did not show they know
  gets the section. Later topics link to it.
- **Code notes**, when chosen: which topics get a paired page, and the files it covers.
- **Quiz depth**: the one chosen, and under each topic which sections it quizzes.
- **Resources** worth adding, as in topic-explainer's Phase 4, for the user to pick from.
- **Cost**: topic-explainer's depth table, per topic, adjusted for the quiz depth, plus the code notes.

Give every section its node id in the plan. Builders run in parallel and link to each other's sections.

## 4. Build

- Create `<study>/registry.json` (schema in `<base>/scripts/hub.py`) with every planned page before
  building, so every builder writes into one place. Exam: a `tier` per explainer. Topic:
  `"mode": "topic"` and an `order` per explainer, no tiers. Both: `"tutor"`, the quiz depth chosen.
- Fan out independent work in parallel subagents in ONE message. Exam: one per explainer, one for the
  conceptual mocks, and, only when `code` names a repo, one for code notes + cheatsheet and one for the
  coding mocks. Topic: one per topic page, and one for the code notes when `code` names a repo. All explainers follow topic-explainer, verify gate included; in a topic pack the gates
  above replace its Phases 3 to 5.
- A builder starts with none of this conversation and has not read the skills, so every brief opens
  with this block, filled in. `<te>` and `<ce>` are the sibling skill folders, as absolute paths.

  A topic page:
  ```
  Read <te>/SKILL.md in full, then <te>/reference/authoring-rules.md, before writing anything.
  Write: <study>/explainers/<id>/nodes.json in the Node schema of that SKILL.md, with sources.json
    and source.txt beside it. Every section follows the schema's template: hook, spiral (intuition,
    concrete, formal), wrongTurn, sources, and a visual as Phase 6b says.
  The page is generated: build.mjs fills assets/template.html from nodes.json. Write no HTML, CSS or JS,
    and do not run build.mjs or publish; pack.py does both for the whole pack.
  Quiz depth: set meta.tutor to "<off | light | full>" and write quiz fields as Phase 6 says for it.
  Ask the user nothing: the plan and diagnostic below replace Phases 3 to 5.
  Done when: node <te>/assets/verify.mjs <study>/explainers/<id>/nodes.json
    --source <study>/explainers/<id>/source.txt exits 0. Report its last line and any warnings you left.
  ```
  Code notes, cheatsheet or mocks:
  ```
  Read <ce>/SKILL.md in full, then <ce>/references/generators.md (and formats.md for mocks,
    oral-review.md for oral prep), before writing anything.
  Write: annotated study files sliced with <ce>/scripts/codeslice.py and listed in <study>/books.json.
    topdf.py renders the pages from them: write no HTML, and never edit, commit or push the user's code.
  Done when: every function has its notes (check_coverage passes) and every cited line was checked.
  ```
- Give each the verified facts it needs so they agree. Exam: spec parts, file paths, exam format.
  Topic: the full ordered plan with node ids, the diagnostic results, the source texts, the depth and
  image settings, and the resources picked for that topic.
- To use a concept from an earlier topic, a page names it in `assumes`, declares it in `concepts` as
  `{"introducedBy": "<topic id>.html#<node id>"}`, and links there in the text. It never rewrites it.
- Code notes follow code-explainer: full functions verbatim, never commit or push the
  user's repos, never edit their source. Each page has `"pairs": "<topic id>"`.

## 5. Link, publish, check

The whole pack publishes as **one artifact** (the default, `"publish": "bundle"`): the hub is its
`index.html` and every other page sits beside it, linked by file name. A pack costs one artifact,
not one per page, and every page shares the reader's levels, ticks and chat.

1. **Build the bundle.** `python3 <base>/scripts/pack.py <study>` (topdf, sources page, verify+build
   every explainer, hub, rail, then `<study>/bundle/`; stops on the first failure). It prints the
   `publish_files` file list. Open `<study>/bundle/index.html` locally to check it.
2. **Publish once.** `publish_files` with that list (title "<course> study hub", no slug), then
   `declare_capabilities` with `{"sample": {"images": true}, "db": {}, "user": {}}`: `sample` runs the
   tutor, `db` and `user` keep each reader's levels. Add `"assets": {}` when step 3 applies. Record
   `slug`, `url` and `version` under `registry["bundle"]`; declaring publishes a new version, so
   record that one.
3. **Local files as sources** (skip when no page cites a local file). Upload the slides, papers and
   exams to the same artifact (upload_asset, up to 25 files a call), record each in
   `registry["sources"]["files"]` with its asset url, map each code repo to its code-notes page in
   `registry["links"]`, then `python3 <base>/scripts/sources.py <study> relink`:
   citations become `sources.html#L05-18`. No published page may keep a file:// link (the page shows
   one as plain text, never as a dead link).
4. **Republish.** `pack.py <study> --skip-pdf`, then `publish_files` with `slug`, `base_version`
   and `mode: "replace"`. One call per change, whatever the page count.
5. **QA.** Have a subagent open the hub, one explainer, one code page and the sources viewer in the
   browser, in light and dark, and click between them, including every link from one topic to
   another's section (the verifier does not check those), and report defects. Fix, rebuild, republish
   before reporting done.

A pack with `"publish": "pages"` in its registry keeps the older one-artifact-per-page flow: pack.py
then lists each page's slug to republish. To move such a pack (or one published before bundles
existed) to a bundle: delete the key, keep every item's old `url`, run
`python3 <base>/scripts/sources.py <study> relink` (it rewrites citations that point at the old
per-page artifacts, slide viewer included, to bundle file names), then `pack.py`, publish the bundle,
upload the slides to it, record the new asset urls, relink and republish. Check that no page still
links to `claude.ai/artifact/` (`grep -l claude.ai/artifact <study>/bundle/*.html`); only then offer
to delete the old per-page artifacts, and the user confirms.

## 6. Hand off

Give the user the hub link (the bundle artifact's url) and one line per tier, or per topic in order.
Unless the pack's `tutor` is `off`, say that "Quiz me" in the chat on any page starts the tutor, and
offer `socratic-tutor` for the terminal: it reads the same registry and picks up the levels reached on
the page. With it off, say the chat answers questions and that a re-run can add quizzing. Before the user
shares a pack, check the licences of its source texts (topic-explainer, Sharing) and third-party code.

## Re-runs

New lecture, paper, homework or sample exam: run scan.py again on a folder, or take the new source. It
lists only unused sources. Run the gates only about those, reusing the diagnostic results in an
existing page's `nodes.json` and the registry's `tutor` and code-notes choices. To change the quiz depth
of a built pack, set `tutor`, have each topic's `meta.tutor` and quiz fields rewritten to match, and
rebuild: pack.py refuses a pack whose topics disagree with it. Plan only the new pages: a new exam may change tiers, a new topic takes
its place in `order`. Build, add to the registry, upload new files to the bundle artifact and relink,
then `pack.py` and republish the bundle. The hub, rails, levels and ticks carry over.
