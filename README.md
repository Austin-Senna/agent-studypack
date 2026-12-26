# agent-studypack

A Claude Code plugin for learning a topic or preparing for an exam from your own sources and your own code. It builds one linked set of pages and puts a Socratic tutor beside them: the pages are the reference, the tutor is how you study. Four skills work together. Start with **studypack**: give it a subject, some papers or a course folder and it runs the rest.

| Skill | What it makes | Use it for |
|---|---|---|
| **studypack** | Asks whether you are learning a topic or preparing for an exam, gathers the sources (papers, URLs, a folder, a course's slides, repos, specs and past exams), asks for what is missing, plans the pages, builds them with the other skills, and publishes the whole pack as one artifact with the hub as its front page | "Make me a study pack on Arm hypervisors from these three papers", "Make me a study pack for my final from ~/courses/ds" |
| **topic-explainer** | One page per topic: background sized to what you know, short sections by priority, figures and step-by-step diagrams, references per section, and the tutor in a side chat that reads the sources | Papers, topics, lectures, the concepts a homework assumes |
| **code-explainer** | Annotated code notes (whole functions verbatim, why each line), a printable cheatsheet, mock exams with rubric solutions, oral code review prep, compiled to PDF and web pages | Code you wrote and will be examined on |
| **socratic-tutor** | The same tutoring in the terminal: one question at a time, a skill map with levels 0-5, spaced review | Drilling to mastery; in a study pack it asks from the compiled pages and resumes from the levels the pages saved |

Concepts before code: the tutor asks about an idea, you look it up in the explainer when you need to, and the code notes show where it is implemented.

socratic-tutor is adapted from Jane Street's [agent_skills](https://github.com/janestreet/agent_skills) (MIT). See [Credits](#credits).

## What it looks like

A pack built from three papers on Arm hypervisors (KVM/ARM, BlackBox, Arm CCA) and the code they describe.

**1. One hub for the whole pack.** Every topic in learning order, with a level from 0 to 5 for each of its skills. A topic opens to show the skills by name.

![The hub at 0%, with the first topic opened to its four skills](docs/images/1-hub.png)

**2. Each topic is a page to look things up in.** Short sections marked P0, P1 or P2, with diagrams that build up one step at a time. The contents on the left show the level of each skill.

![A topic page with a three-step diagram of trap-and-emulate](docs/images/2-topic.png)

**3. Code notes sit beside the topics.** The real code, whole, with a note on the lines that matter, grouped by part.

![Code notes for the KVM/ARM world switch](docs/images/3-code-notes.png)

**4. The tutor asks, and only its grading moves a level.** Quiz me asks one question about a whole skill. Here a right first answer placed "Trap-and-emulate" at level 2, and the tutor moved to the next skill.

![The tutor's chat with a level-up card from 0 to 2](docs/images/4-quiz.png)

**5. The hub keeps score.** The skill shows 2/5, and the topic and pack bars have moved.

![The hub after one answer, first topic at 13%](docs/images/5-hub-after.png)

## Install

```
claude plugin marketplace add Austin-Senna/agent-studypack
claude plugin install agent-studypack@agent-studypack
```

Manual install: clone this repo and copy or symlink each folder under `skills/` into `~/.claude/skills/`.

## Learning a topic

```
/agent-studypack:studypack help me learn Arm hypervisors in depth from these three papers, with the KVM/ARM code
```

studypack collects the sources, asks whether there is code to read alongside, and checks once what you already know with a few plain true-or-false statements. It then shows the plan (topics in learning order, the skills under each, the cost) and waits for a yes. The result is one artifact: a hub listing the topics in order with a level beside each, a page per topic, and code notes beside the topics they implement.

## The tutor

Every page of a pack has the same chat on the right, and it is the main way to study. Press **Quiz me** and it asks one question at a time, grades the answer against the page and its sources, and follows up on what you missed. You can paste an image into it, ask it anything about the sources, or tell it to move on.

How much it quizzes is chosen when the pack is planned, with the cost of each: **full** (every main section, the default), **light** (only the core sections of each topic) or **off** (the chat just answers questions). studypack asks this, and whether to build code notes, before it shows the plan.

- **Skills are the big sections.** Each topic has 4 to 8 top-level sections, and those are what get a level from 0 to 5. The short sections under them are material: a question can draw on any of them, or connect two, so questions are about the idea, not one paragraph.
- **Placement.** If your first answer on a section is right without help, it starts at level 2. After that a level takes two right answers, one of them without help. 4 is the target.
- **Surprise reviews.** After every three finished topics, and at the end of the pack, a short mixed review pairs sections from different topics. A miss lowers that section one level. Once the pack is complete, Quiz me turns into spaced review of whatever was asked longest ago.
- **Code is quizzed too.** Code notes belong to the section they implement, and questions about the code count toward that section's level.
- **Ask for anything.** "Ask me about X" goes to the skill that covers X, even when your words are not its title. If no skill covers it but the sources do, the tutor offers to make it a skill of your own, saying what it would cover and about how many questions it takes. On a yes it gets its own bar under "Your own" on the hub, outside the pack's percentage.
- **Ticks are yours, levels are the tutor's.** A tick means "I read it and think I get it"; the tutor asks about ticked sections first, and only a graded answer moves a level.

Levels, ticks and the conversation are saved per person in the artifact. In the terminal, `/agent-studypack:socratic-tutor` reads the same levels and continues from them.

## Studying a course

```
/agent-studypack:studypack ~/courses/ds, final in two weeks, oral code review too
/agent-studypack:socratic-tutor quiz me for the final
```

studypack runs `scripts/scan.py` on the folder, shows what it found, and asks about the gaps (no sample exam, a homework without its spec, holes in the slide numbering) and whether to add more sources. After you approve the plan it builds everything and publishes the pack as one artifact. Run it again when a new lecture or homework lands: it only picks up what no page uses yet. The skills also work alone:

```
/agent-studypack:code-explainer my distributed systems homeworks in ../ds, oral review + finals
/agent-studypack:topic-explainer lectures 05-06 from ../ds/slides
```

A `registry.json` in the study folder lists every compiled page (explainers by priority tier, code notes paired with the explainer they implement, mock exams with separate solution links). socratic-tutor reads it to choose what to quiz, and studypack's scripts turn it into the pack:

| Script (`skills/studypack/scripts/`) | Does |
|---|---|
| `scan.py` | Inventories a course folder; on a re-run, lists only sources no page uses yet |
| `pack.py` | Rebuilds everything in order: PDFs and web pages, sources viewer, every explainer (verify first), hub, rail, bundle |
| `hub.py` | The hub page: every page by tier, mocks with separate solutions, ticks |
| `nav.py` | The course rail on every page |
| `sources.py` | The slide viewer page, and relinking every citation to the exact slide |
| `bundle.py` | Puts the hub and every page beside it into one folder that publishes as **one artifact**: a course costs one artifact, not one per page |
| `registry.py`, `look.py` | Shared: where each page lives and how pages link (`resolve`); the shared theme |

Pages link to each other by file name (`joins.html`, `sources.html#L05-18`), so the bundle folder works on disk and published alike. A registry with `"publish": "pages"` keeps the older one-artifact-per-page layout. Priority 1 is what the course's real or sample exams visibly test; nothing is dropped, the rest is priority 2.

Every page shares one reading theme (`skills/topic-explainer/assets/theme.css`): a Medium-like serif column in light and dark, sans headings, and one accent colour kept for key terms and links. Each page has a rail back to the hub, and the hub shows a tick beside every page, the level of every topic and one progress bar. A light or dark theme button is on every page.

Citations never point at files on your disk: the slides and exams are uploaded to the pack's artifact, `sources.py` adds a viewer page and relinks every citation to the exact slide, and links into your code open the matching code-notes page. Long code blocks read in pages (with ‹ › arrows) or all at once.

Quiz and prediction questions always offer a real "I don't know" answer, so nobody has to guess or type "not sure".

Requirements for studypack and code-explainer: Python 3.9 or later, and Google Chrome (headless, for PDFs).

---

# topic-explainer

Turns a paper, arXiv ID or topic into one interactive page, the same kind studypack builds for each topic of a pack. It checks what you already know, adds short background sections for the gaps, explains each idea in plain words before naming it, puts the tutor beside it, and publishes the result as a single HTML page (a Claude artifact, or a local file).

## What it's for

- **Exploring a topic.** You are new to a paper or field and want the map: what it claims, what you need to know first, and whether the claims hold up.
- **Deepening one idea.** You know the basics and want one mechanism properly ("go deeper on PPO's clipping"). The tree stays narrow and goes several levels down, and it pulls in extra sources (the original derivation, a worked example, a critique) to explain that one thing from several angles.

Say which you want in the request. It infers it otherwise, and asks if it can't tell.

## Use

The easiest start is to just ask:

```
/topic-explainer                         # asks what you want to learn
/topic-explainer explain PPO to me       # plain language works
```

Or hand it a source directly:

```
/topic-explainer 1706.03762              # arXiv ID
/topic-explainer ~/papers/x.pdf          # local PDF
/topic-explainer <src> --add <url>       # extra sources
/topic-explainer <src> --depth deep      # quick (default), standard or deep
/topic-explainer <src> --tutor off       # a chat that only answers questions
```

### How a run goes

1. **Find the source.** A topic triggers a search, and you pick from 4 to 6 candidates. An arXiv ID, path or URL is used as is.
2. **Probe what you know.** It asks whether you have experience with the topic, plus depth and image settings. If you say yes, it checks with 4 or 5 quick true-or-false statements, written in plain words, instead of trusting a self-rating. Each statement names the background section it decides. Gaps become short sections under **Background** in the contents, so you can skip any it got wrong.
3. **You pick extra resources.** It shows the planned outline, with each section's priority (P0 is what the paper's claims rest on, P2 is there to look up), and proposes named resources that fill your specific gaps: a tutorial for a missing prerequisite, the paper a claim leans on, a replication of a result. Each comes with what it adds and an estimated cost (about $1 each). Nothing beyond the source and one search is spent until you choose.
4. **Research and write.** Subagents read only what you picked. The explanation is then written from the source and those resources.
5. **Verify, then ship.** A deterministic checker (plain code, not a model) must pass before anything is built. You get a local page at `~/explainers/<slug>/` (or a folder you name) and, if connected to claude.ai, a published artifact.

A quick run with no extra resources costs about $1.50 to $2.

## Requirements

- **Required:** Node.js 20 or later.
- **Optional:** `pdftoppm` (poppler) for cropping figures the arXiv HTML dropped; a browser tool (Playwright MCP or Claude in Chrome) for screenshotting inline-SVG figures and checking visuals; the Artifact tool (Claude Code connected to claude.ai) for publishing. Without it you get a local `index.html`.
- **Outside claude.ai:** the chat and the tutor need the claude.ai viewer and hide themselves otherwise; levels, ticks and the quick checks still work, saved in the browser. Mermaid diagrams load from jsDelivr, so a local file needs internet for them.

## What you get

- Short background sections, sized to what you already know, grouped apart from the main content
- Plain explanations in sections of at most 300 words, each marked P0, P1 or P2: the idea first, then its name; depth comes from more sections, not longer ones
- Every claim linked to its source, with numbered references per section that open in place
- The paper's own figures, plus diagrams that build up one step at a time
- The tutor in a side chat that reads the sources and takes pasted images, with a level from 0 to 5 per top-level section
- A low-commitment quick check on sections: multiple choice or true/false with a reason on every option and a real "I don't know"
- Notes on what could not be verified, kept in a collapsed dropdown

## Sharing and copyright

Artifacts are private to you by default. A page embeds the full text of its sources so the chat can read them, and many papers' licences do not allow redistributing that. Before sharing a page publicly, move `sources.json` aside and rebuild (the chat falls back to section text), or share only pages built from openly licensed sources. Viewers not signed in to Claude will not get the chat.

## Development

```
cd skills/topic-explainer && npm test            # explainer renderer, tutor, verifier, build
python3 -m unittest discover -s skills/studypack/tests   # registry, hub, rail, bundle, code notes
```

Layout: each skill keeps its own scripts. `studypack/scripts/` is the course pipeline (registry, hub, rail, sources, bundle); `code-explainer/scripts/` slices code and renders PDFs (`codeslice.py`, `topdf.py`); `topic-explainer/assets/` builds and verifies explainer pages and holds the shared theme.

## Credits

`skills/socratic-tutor` is adapted from the `socratic-tutor` skill in Jane Street's [agent_skills](https://github.com/janestreet/agent_skills), Copyright (c) 2026 Jane Street Group, LLC, used under the MIT licence. Their notice is kept in `skills/socratic-tutor/LICENSE-janestreet.md`. The study-pack mode, umbrella levels, placement and mixed reviews were added here.

## License

MIT. The Jane Street notice above covers the parts of `skills/socratic-tutor` that come from their repository.
