---
name: studypack
description: The front door for studying a whole course. Point it at a course folder (slides, homework repos, specs, past exams) and it inventories the sources, asks for what is missing, plans the pages with a cost gate, then builds them with the sibling skills - code-explainer for the user's own code, research-explainer for lecture concepts, mock exams and a cheatsheet - links every citation to the real slide, and publishes one hub that links everything, ready for socratic-tutor. Re-run on the same folder to add only what is new. Use whenever the user wants to study for an exam, final, midterm, quiz or oral code review from a folder of course material, says "make me a study pack / study hub / prep for my final", or asks to add new lectures or homeworks to an existing pack.
---

# Study pack: one course folder in, one hub out

Three skills do the work; this one decides what to run and in what order, and talks to the user at
the two points where their answer changes the result: what the sources are, and what to build.

| Skill | Builds |
|---|---|
| `code-explainer` | code notes from the user's own code, cheatsheet, mock exams with solutions, oral prep, the hub, the course rail, the sources viewer |
| `research-explainer` | one interactive explainer per lecture topic |
| `socratic-tutor` | quizzes the user from what was built, highest priority first |

`<base>` below is this skill's base directory: its `scripts/` hold the course pipeline (scan, registry,
hub, rail, sources, bundle, pack). code-explainer's `topdf.py` and research-explainer's build are
called from `pack.py`; you never run them by hand for a pack.

## 1. Scan (no questions yet)

```
python3 <base>/scripts/scan.py <course folder> [--study <study dir>]
```

It classifies every document (slides, exam, spec, reading, other), finds the code trees (git repos
with source), writes `<study>/inventory.json`, and lists gaps: no exams, holes in slide numbering,
code without a spec. With an existing `registry.json` it lists only sources no page uses yet: that
is a re-run, and the plan covers just those.

Read what it found before asking anything. Open a sample of each kind (first pages of a deck, the
exam's question types, each spec's part list): the plan depends on what is inside, not on names.

## 2. Sources gate (one AskUserQuestion call)

Show the inventory in a few lines (counts per kind, the code repos, anything it could not classify),
then ask, in one call, only what you cannot settle yourself:

1. **Missing sources**, one question per real gap from scan.py, with concrete options, e.g. for no
   exam: "I'll paste a link or path", "There is none: tier by lecture emphasis", "Skip mocks".
2. **More sources?** "Anything else to include?": options "Course website or syllabus URL",
   "More files (I'll give paths)", "Lecture recordings or notes", "No, this is everything".
3. **The exam**: format (paper, open-book, coding, conceptual, oral code review) and date, if the
   spec or syllabus does not already say. The format decides the deliverables.

Never invent a missing source. If the user has none, say what that costs (tiers from emphasis, not
from exam evidence) and continue.

## 3. Plan and cost gate

Propose the pack as a short table and stop for a yes:

- **Tiers.** Priority 1 is what past or sample exams visibly test; priority 2 is the rest. Nothing
  is dropped. Name the evidence for each tier-1 topic (exam question, rubric line).
- **Pages.** One explainer per lecture topic group (usually 1-2 decks each), code notes per
  homework paired with the explainer it implements, cheatsheet, mocks (coding and conceptual, with
  solutions) and oral prep only if the exam format calls for them.
- **Cost.** Explainers dominate: each reads its decks and writes ~8-15 sections. Say roughly how many
  pages, and that independent pages build in parallel subagents.

## 4. Build

- Create `<study>/registry.json` (schema in `<base>/scripts/hub.py`) with every planned page and its
  tier before building, so every builder writes into one place.
- Fan out independent work in parallel subagents in ONE message: one per explainer (following
  research-explainer, including its verify gate), one for code notes + cheatsheet, one for mocks.
  Give each the verified facts it needs (spec parts, file paths, exam format) so they agree.
- Code-explainer's rules apply to all code: full functions verbatim, never commit or push the
  user's repos, never edit their source.

## 5. Link, publish, check

The whole pack publishes as **one artifact** (the default, `"publish": "bundle"`): the hub is its
`index.html` and every other page sits beside it, linked by file name. A course costs one artifact,
not one per page, and the reader's ticks are shared by every page.

1. **Build the bundle.** `python3 <base>/scripts/pack.py <study>` (topdf, sources page, verify+build
   every explainer, hub, rail, then `<study>/bundle/`; stops on the first failure). It prints the
   `publish_files` file list. Open `<study>/bundle/index.html` locally to check it.
2. **Publish once.** `publish_files` with that list (title "<course> study hub", no slug); record
   `slug`, `url` and `version` under `registry["bundle"]`. Declare the artifact's capabilities in one
   call: `{"sample": {}, "assets": {}}` (`sample` drives the explainers' chat and tutor).
3. **Sources.** Upload the slide decks and exams to the same artifact (upload_asset, up to 25 files a
   call), record each in `registry["sources"]["files"]` with its asset url, map each code repo to its
   code-notes page in `registry["links"]`, then `python3 <base>/scripts/sources.py <study> relink`:
   citations become `sources.html#L05-18`. No published page may keep a file:// link (the page shows
   one as plain text, never as a dead link).
4. **Republish.** `pack.py <study> --skip-pdf`, then `publish_files` with `slug`, `base_version`
   and `mode: "replace"`. One call per change, whatever the page count.
5. **QA.** Have a subagent open the hub, one explainer, one code page and the sources viewer in the
   browser, in light and dark, and click between them, and report defects. Fix, rebuild, republish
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

Give the user the hub link (the bundle artifact's url) and one line per tier. Offer `socratic-tutor`: it reads the same registry
and quizzes priority 1 first.

## Re-runs

New lecture, new homework, new sample exam: run scan.py again. It lists only unused sources. Ask
the sources gate only about those, plan only the new pages (and any tier change a new exam implies),
build, add to the registry, upload new files to the bundle artifact and relink, then `pack.py` and
republish the bundle. The hub, rails and ticks carry over.
