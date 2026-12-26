---
name: code-explainer
description: Explain code the user wrote, for an exam or code review - full functions verbatim with annotations, who-calls-us chains, traps and check-yourself questions - and build the rest of a study pack around it: a printable cheatsheet, mock quizzes/finals (coding and conceptual) with rubric solutions, oral code review prep, and a hub page linking every compiled page. Build an exam or code-review prep pack from a codebase the user wrote (a course assignment, a project repo) and the course lectures - a printable cheatsheet of their real code, guided study notes per assignment part and per lecture, mock quizzes/finals (coding and conceptual) with rubric solutions, or oral code review prep - compiled to PDF. Use this whenever the user wants to study, review, or get quizzed on their own code for an exam, quiz, midterm, oral exam, code review, viva, or interview walkthrough, or asks for a "cheatsheet", "study guide", "lecture notes", "mock quiz", "practice final" or "oral review prep" for a homework/repo/course, even if they do not say "pack" or "PDF".
---

# Code explainer: a study pack from the user's own code

One of four skills in agent-studypack. **studypack** is the front door for an exam or a topic and
drives the others. **topic-explainer** makes the concept pages (lectures,
the background a homework assumes) with diagrams and a built-in tutor; **code-explainer** (this
skill) explains the user's code and builds the pack around it; **socratic-tutor** drills the user
on whatever has been compiled, highest priority first. Concepts before code: the user reads the
explainer for an idea, then the code notes that implement it.

The user is preparing to be examined on code they wrote: an open-book paper quiz (cheatsheet),
learning it properly (study notes), practicing (mock quizzes), or an oral code review where
they must explain and defend their design. Everything is grounded in THEIR code, quoted
verbatim, and checked against the real sources. A wrong fact on a cheatsheet costs points in
the exam room, so accuracy beats coverage.

## What to make (default set)

| Deliverable | Purpose | Shape |
|---|---|---|
| Cheatsheet | Look things up fast during an open-book exam | index, shared helpers, one section per assignment part, quiz answer sheet |
| Study notes | Learn it | background chapters, then one guided file per part, check-yourself Q&A |
| Lecture / concept notes | Learn the material the code assumes | interactive topic-explainer pages with diagrams (preferred), plus markdown notes split into topic-sized PDFs; see `references/lectures.md` |
| Mock quizzes / finals (3) | Practice under time | modeled on the course's real past exams; match the real split (e.g. a coding section and a conceptual section are separate timed mocks); solutions with rubrics |
| Oral review prep | Explain and defend | see `references/oral-review.md` |

Ask only if it is unclear which of these they want; otherwise make the cheatsheet, study notes
and three quizzes, plus lecture notes when they mention lectures or a final, and oral prep when
they mention an oral exam / code review. Ask for the exam format (sections, minutes, open or
closed book) if unknown: it decides the mock shape.

## Workflow

1. **Get the ground truth.** `git pull` if asked (never commit or push: the user is usually
   mid-assignment). Find the spec (ask for it if not in the repo; old public versions of a
   course spec often differ from this term's), the source files, any test scripts, and past
   quizzes / rubrics (Gradescope PDFs: `pdftotext -layout`). The code is the truth when the
   spec and code disagree; say so when they do.
2. **Look for a previous pack** in the user's sibling repos (e.g. `../*/study/`). Match its
   look, layout and naming; the user already likes it.
3. **Plan the parts** from the spec's part list. Each part becomes one section in both the
   cheatsheet and the study notes.
4. **Write `notes.py`** (all annotations, one place) and two small generators that slice code
   with `scripts/codeslice.py`. See `references/generators.md` for the full pattern and a
   worked example. Then hand-write headers, index, background chapters, quiz files.
5. **Delegate in parallel when the pack is big:** one agent per lecture or per pair of related
   lectures (`references/lectures.md`), one per group of assignment parts, one per exam type.
   Fresh agents with a full brief are cheaper than forks once the parent context is large.
   Otherwise: fork one agent for the study notes and one for
   the quizzes while you do the cheatsheet; pass them the verified facts (sizes, line numbers,
   known bugs) so they do not re-derive them differently. Forward any new spec info to them.
6. **Verify** every number, line number and claim (see Accuracy), then build:
   `python3 <skill>/scripts/topdf.py <study dir>` (reads `<study>/books.json`).
7. **Check the PDFs visually** (`pdftoppm -r 80 -f N -l N -png`, then look at the image) for
   wrapping, blank pages, missing covers.
8. **Report** briefly: files, page counts, anything in the user's code that looks wrong or
   missing (a quiz-relevant bug is worth flagging; fix their code only if they agree).

Built by studypack as a subagent: read this file and `references/generators.md` in full before writing
(`formats.md` for mocks, `oral-review.md` for oral prep). The pages are rendered by `topdf.py` from the
study files in `books.json`; write no HTML by hand.

## In a topic pack

When studypack builds a pack to learn a topic, this skill makes only the study notes: one notes page
per topic that has code, no cheatsheet, mocks or oral prep unless asked. The code may be the user's or
a reference implementation they chose; for third-party code, name the repo, path and commit in each
file's intro comment.

- Register each page as `{"id", "kind": "notes", "pairs": "<topic id>", "title", "html": "html/<book>.html"}`,
  where `<book>.pdf` is its entry in `books.json`. `pairs` puts it beside that topic on the hub and
  must be the id of an `explainer` item, or the hub leaves the page out.
- `pack.py` puts what that book's sections hold in `pack.json`, where the tutor reads it with
  `read_code`: each function whole, with its IDEA block and end-of-line notes, and each `.md` or `.txt`
  section under its title, up to 24,000 characters. Assembly and macros are not sliced, and two
  functions or sections with one name on a page keep only the last.
- Link each part to the umbrella it is about: `<topic>.html#<umbrella id>`, the paired topic's top-level
  section, in the part's guide. The first such link in a file credits it, and every section of the
  same part, to that umbrella: the tutor asks about that code there, and "Quiz me" on that section starts
  there. A file that links to more than half of the topic's umbrellas counts as an overview and is
  credited to none.
- Head each function `---- name  (file:line)` and each assembly routine `====== file:line  name: what it is ======`:
  the tutor's list of the code, and its link back to it, come from those lines.
- A page built without `books.json` also needs `"src": "<folder>"` on its item: the tutor gets the `.md`
  and `.txt` files in it, in file order, each under its first `# ` heading.
- A system with no public code can still have a notes page: a step-by-step walk through the paper's
  interface and workflows, in `.md` sections with its figures and links to the topic's umbrellas
  (`references/generators.md`). Say at the top that it restates the paper, cite the section behind each
  step, and label any pseudocode as a restatement. Never present invented code as the system's.

## The hub: one page with every link

The course pipeline lives in the **studypack** skill (sibling folder, `<sp>` = `../studypack`):
registry, hub, rail, sources viewer, bundle and the one-command rebuild. This skill writes the code
pages and PDFs (`codeslice.py`, `topdf.py`) and registers them.

Keep `<study>/registry.json` (schema in `<sp>/scripts/hub.py`) listing every compiled page: explainers
by priority tier (by `order` in a topic pack), code notes paired to the explainer they implement, each mock with separate exam
and solutions links, and reference sheets. `python3 <sp>/scripts/hub.py <study>` renders
`<study>/explainers/hub/index.html`.

- **One artifact per pack** (default; `"publish": "bundle"`). `pack.py` ends with `bundle.py`, which
  copies every page into `<study>/bundle/` flat: `index.html` (hub), `sources.html`, `<id>.html` for
  explainers, notes and references, `<id>.html` + `<id>-solutions.html` for mocks. Every link between
  pages is that bare file name (`registry.resolve`), so the folder works on disk and as one artifact.
  Publish it with publish_files (record `slug`, `url`, `version` under `registry["bundle"]`),
  declare its capabilities once (studypack, step 5), and republish with `mode: "replace"`. Item ids
  must be file-name safe and never `index` or `sources`. `"publish": "pages"` keeps the old flow
  (one artifact per page, urls and slugs per item).

- Artifacts cannot hold PDFs, so `topdf.py` also writes every book and file as a web page under
  `<study>/html/`; the bundle carries them.
  `--web-only` rebuilds just the pages, in seconds.
- A book's web page keeps the PDF's cover-per-section structure as subpages, like an explainer's
  tree: a contents sidebar with one entry per section (sections titled `<part>: <label>` nest under
  their part, see `references/generators.md`), one section on screen at a time with
  previous/next, a `#sNN-name` link per section, and mentions of a sibling file (`bg1_disk_layout.md`)
  linking to its subpage. Single files under `html/individual/` stay plain pages.
- Mocks: register each one with its own exam page and its own solutions page (the
  `html/individual/` files), never the combined quiz book, so the solutions are one click away
  and never on screen while the exam is.
- Tiers come from evidence, and the hub says which: "priority 1" is what the course's real or
  sample exams visibly test. Never drop a topic for being unimportant; put it in priority 2.
- For a whole course, the `studypack` skill is the front door: `<sp>/scripts/scan.py <course folder>`
  inventories slides, exams, specs and code repos, flags gaps, and on a re-run lists only sources
  no page uses yet. studypack then drives this skill and topic-explainer.
- `python3 <sp>/scripts/nav.py <study>` adds a course rail to every page in the registry: a thin
  left strip that opens into the hub plus expandable folders (tiers, code notes, mocks, reference),
  current page marked. Run it after hub.py and after any rebuild (topdf.py and build.mjs overwrite
  pages), then republish.
  The hub has a tick beside every page's name, where the reader marks it understood. In a bundle the
  ticks sync between the reader's devices, and the tutor asks about ticked topics first.
- Every page shares one look: `topic-explainer/assets/theme.css` (Medium-like: white or #191919
  page, one ~800px serif column at 21px, sans headings, the accent only on **bold** key terms and
  links). Diagrams, figures and code sit inside the column on cards. Change the look there only;
  build.mjs, topdf.py (web pages), hub.py and nav.py all read it. Write `**term**` for the few
  words that deserve colour, never whole sentences.
- In code pages, each source file (a `// ===== name =====` banner in a study file) renders as its own
  block with a name bar, alternating backgrounds, so files never run together. A long block reads in
  two modes the reader switches and the browser remembers: pages (a printed page each: 60 lines, 80
  in compact books, < > arrows and "page 2
  of 5", so the end of a function is never a surprise) or show all.
- **Never publish a file:// link.** A published page cannot open the user's disk, so a citation like
  "L05 slides, s.18" must point somewhere real. Upload the slide PDFs and sample exams to the bundle
  artifact with upload_asset (it declares `assets`), record each asset url in `registry.json` under `sources` (key, title, local path, asset) and map code folders to
  their code-notes pages under `links`. Then `python3 <sp>/scripts/sources.py <study> page` writes
  the viewer (renders a PDF page by page; `#L05-18` opens L05 at slide 18, since the platform passes
  only a plain `#name`), and `sources.py <study> relink` rewrites every file:// url (to
  `sources.html#L05-18` in a bundle) in each explainer's
  nodes.json and sources.json, inline `[L03 s.25](file://...)` citations included. Re-run verify.mjs,
  rebuild, nav.py, republish. Anything it cannot match loses its url instead of staying dead. Before
  relinking, an explainer shows a file:// citation as its label alone.
- **Rebuild with one command:** `python3 <sp>/scripts/pack.py <study>` runs topdf, the sources
  page, verify + build for every explainer, hub.py, nav.py and bundle.py in that order, stops on the
  first failure, and prints the publish_files call for the bundle (`--skip-pdf` when only explainers
  or the registry changed).
- socratic-tutor reads the same registry to choose what to quiz.

## Rules the user cares about (learned the hard way)

- **Full functions, never trimmed.** Slice whole functions verbatim (signature to closing
  brace) with `codeslice.py`. Trimmed snippets are unreadable and hide the error paths that
  rubrics grade. Hand-copying code invites typos; slicing cannot drift.
- **Explain logic with comments, not highlights.** Each function gets an IDEA block above it
  (one line for simple helpers; a short paragraph for genuinely complicated functions: the
  cases, the ordering, why it is built that way). Lines with math or a design choice get an
  end-of-line note: what the arithmetic means (ceil division, unit conversions, bit offsets,
  overflow-safe checks) and why. No colored highlight bars: the user found them annoying.
- **Explain every constant.** A table row like `X = 56 * 256` needs a "why" (where 256 comes
  from, what limit it enforces). An empty "why" cell is a gap the user will ask about.
- **Who calls us.** For every function the user implemented, show the call chain from the
  syscall / framework entry point down to their function, with file:line in the real source
  tree, so they can answer "where is this called" questions.
- **Cheatsheet layout:** index first, then ONE helpers section (signature table: returns,
  locking, sleeps, used in), then one section per part ordered header/ops tables ->
  implementation -> "helpers used (section 01)". Big helpers that ARE a part's core logic stay
  in that part. Compact print: 7pt, tight spacing, but **keep a full cover page per section**
  (the user navigates by covers in the exam).
- **Study notes layout:** per part: goal, who calls us, full annotated functions (helpers
  stay inside the part where they are first needed, since here you learn why they exist),
  traps, check-yourself questions with answers at the bottom. Normal print size.
- **Terse.** Every sentence earns its place. No em dashes. Tables over paragraphs.
- **Never commit or push**, and never edit the user's source without asking. Generated pack
  files live in `<repo>/study/` (untracked is fine).

## Accuracy

- Line numbers: grep the actual source tree (kernel, framework, library) the course uses;
  cite only lines you checked. Sizes: derive from struct layout and state the arithmetic.
- Do not overstate mechanisms. Before writing "X must happen because Y", trace Y in the code.
  (Example from a past pack: "put_super must flush because evict_inodes frees blocks after
  sync_fs" was wrong for that code; unlinked inodes were already evicted at last iput. The
  correct claim was "put_super is the last hook, so it is the guaranteed final flush".)
- Traces in quiz solutions (link counts, block allocation, message orderings): work them
  step by step against the user's actual code, not the textbook behavior.
- When a subagent reports uncertainty, check it yourself before shipping.

## Mock quizzes

Read `references/formats.md` for the quiz template, rubric style and the habits table. Short
version: copy the real quizzes' shape (duration, point split, rules block, "30 words or fewer"
caps, Gradescope rubric line items); one big "write this function" problem on a VARIANT of
the user's code (never a copy of an existing function), plus where-is-it-called, traces, short
answers, T/F with explanation. Solutions: reference code, line-item rubric, traps.

## Scripts

- `scripts/codeslice.py`: `Slicer(sources, NOTES)`; `.fn(name)` whole function + notes for C,
  C++, Go, Java, Rust, JS/TS, Python; `.block(regex, src)` verbatim structs / ops tables;
  `.check_coverage()` fails if a function has no notes. A note whose line no longer matches
  fails the build loudly, which is the point.
- `scripts/topdf.py <study dir>`: renders every book in `books.json` (dark VS Code style code
  boxes, cover per section, `compact` for cheatsheets) plus one PDF per file in
  `pdf/individual/`. Needs Google Chrome (headless print).
