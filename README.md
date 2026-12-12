# agent-studypack

A Claude Code plugin for studying from your own sources and your own code. Four skills that work together. Start with **studypack**: point it at a course folder and it runs the rest.

| Skill | What it makes | Use it for |
|---|---|---|
| **studypack** | Scans a course folder (slides, homework repos, specs, past exams), asks for what is missing, plans the pages, builds them with the other skills, links every citation to the real slide, and publishes the whole pack as one artifact with the hub as its front page | "Make me a study pack for my final from ~/courses/ds" |
| **research-explainer** | Interactive explainer pages: background sized to what you know, plain explanations, figures and step-by-step diagrams, a side chat that reads the sources, quiz time | Papers, topics, lectures, the concepts a homework assumes |
| **code-explainer** | Annotated code notes (whole functions verbatim, why each line), a printable cheatsheet, mock exams with rubric solutions, oral code review prep, compiled to PDF and web pages | Code you wrote and will be examined on |
| **socratic-tutor** | One question at a time, a skill map with levels 0-5, spaced review | Drilling to mastery; in a study pack it quizzes from the compiled pages, highest priority first |

Concepts before code: read the explainer for an idea, then the code notes that implement it, then let the tutor drill you.

## Install

```
claude plugin marketplace add Austin-Senna/agent-studypack
claude plugin install agent-studypack@agent-studypack
```

Manual install: clone this repo and copy or symlink each folder under `skills/` into `~/.claude/skills/`.

## Studying a course

```
/agent-studypack:studypack ~/courses/ds, final in two weeks, oral code review too
/agent-studypack:socratic-tutor quiz me for the final
```

studypack runs `scripts/scan.py` on the folder, shows what it found, and asks about the gaps (no sample exam, a homework without its spec, holes in the slide numbering) and whether to add more sources. After you approve the plan it builds everything and publishes the pack as one artifact. Run it again when a new lecture or homework lands: it only picks up what no page uses yet. The skills also work alone:

```
/agent-studypack:code-explainer my distributed systems homeworks in ../ds, oral review + finals
/agent-studypack:research-explainer lectures 05-06 from ../ds/slides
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

Every page shares one reading theme (`skills/research-explainer/assets/theme.css`): a Medium-like serif column in light and dark, sans headings, and one accent colour kept for key terms and links. Each page has a Canvas-style course rail back to the hub and a tick to mark it understood, and every explainer section has its own tick in the sidebar; the hub shows a tick beside every link and how many are ticked. Ticks stay in your browser.

Citations never point at files on your disk: the slides and exams are uploaded to the pack's artifact, `sources.py` adds a viewer page and relinks every citation to the exact slide, and links into your code open the matching code-notes page. Long code blocks read in pages (with ‹ › arrows) or all at once.

Quiz and prediction questions always offer a real "I don't know" answer, so nobody has to guess or type "not sure".

Requirements for studypack and code-explainer: Python 3.9 or later, and Google Chrome (headless, for PDFs).

---

# research-explainer

Turns a paper, arXiv ID or topic into an interactive explainer you learn from, not just read. It checks what you already know, adds short background sections for the gaps, explains each idea in plain words before naming it, quizzes you on the parts the paper's claims rest on, and publishes the result as a single HTML page (a Claude artifact, or a local file).

https://github.com/user-attachments/assets/880d88f2-fd43-4f72-8f44-15e12b5036d7

*The explainer was built from four 2026 papers. In the demo you read a section, answer a check, move to a node with a paper figure, then ask the side chat about reward hacking. It answers from the sources and cites them. Recorded from a local build with the chat backed by Claude. On claude.ai the chat runs through the artifact viewer.*

## What it's for

- **Exploring a topic.** You are new to a paper or field and want the map: what it claims, what you need to know first, and whether the claims hold up.
- **Deepening one idea.** You know the basics and want one mechanism properly ("go deeper on PPO's clipping"). The tree stays narrow and goes several levels down, and it pulls in extra sources (the original derivation, a worked example, a critique) to explain that one thing from several angles.

Say which you want in the request. It infers it otherwise, and asks if it can't tell.

## Use

The easiest start is to just ask:

```
/research-explainer                         # asks what you want to learn
/research-explainer explain PPO to me       # plain language works
```

Or hand it a source directly:

```
/research-explainer 1706.03762              # arXiv ID
/research-explainer ~/papers/x.pdf          # local PDF
/research-explainer <src> --add <url>       # extra sources
/research-explainer <src> --depth deep      # quick (default), standard or deep
```

### How a run goes

1. **Find the source.** A topic triggers a search, and you pick from 4 to 6 candidates. An arXiv ID, path or URL is used as is.
2. **Probe what you know.** It asks whether you have experience with the topic, plus depth and image settings. If you say yes, it checks with 4 or 5 quick true-or-false statements, written in plain words, instead of trusting a self-rating. Each statement names the background section it decides. Gaps become short sections under **Background** in the contents, so you can skip any it got wrong.
3. **You pick extra resources.** It shows the planned outline, with a ★ on the few sections the paper's claims rest on (those are the ones you get quizzed on), and proposes named resources that fill your specific gaps: a tutorial for a missing prerequisite, the paper a claim leans on, a replication of a result. Each comes with what it adds and an estimated cost (about $1 each). Nothing beyond the source and one search is spent until you choose.
4. **Research and write.** Subagents read only what you picked. The explanation is then written from the source and those resources.
5. **Verify, then ship.** A deterministic checker (plain code, not a model) must pass before anything is built. You get a local page at `~/explainers/<slug>/` (or a folder you name) and, if connected to claude.ai, a published artifact.

A quick run with no extra resources costs about $1.50 to $2.

## Requirements

- **Required:** Node.js 20 or later.
- **Optional:** `pdftoppm` (poppler) for cropping figures the arXiv HTML dropped; a browser tool (Playwright MCP or Claude in Chrome) for screenshotting inline-SVG figures and checking visuals; the Artifact tool (Claude Code connected to claude.ai) for publishing. Without it you get a local `index.html`.
- **Outside claude.ai:** the chat panel and the tutor need the claude.ai viewer and hide themselves otherwise; quiz time's multiple choice works anywhere. Mermaid diagrams load from jsDelivr, so a local file needs internet for them.

## What you get

- Short background sections, sized to what you already know, grouped apart from the main content
- Plain explanations with a word budget per section: the idea first, then its name; the formal version sits under a collapsed **Details**
- Every claim linked to its source, and each section's sources listed under its title
- The paper's own figures, plus diagrams that build up one step at a time
- Quiz time after the big sections: multiple choice first, then two questions with a Socratic tutor aimed at what you missed, tracking a level per key section
- Prediction questions before the key sections (optional, `--tutor checkpoints` turns them off)
- A side chat that reads the sources, in a panel you can resize; the contents fold away
- Notes on what could not be verified, kept in a collapsed dropdown

## Sharing and copyright

Artifacts are private to you by default. A page embeds the full text of its sources so the chat can read them, and many papers' licences do not allow redistributing that. Before sharing a page publicly, move `sources.json` aside and rebuild (the chat falls back to section text), or share only pages built from openly licensed sources. Viewers not signed in to Claude will not get the chat.

## Development

```
cd skills/research-explainer && npm test            # explainer renderer, verifier, build
python3 -m unittest discover -s skills/studypack/tests   # registry, hub, rail, bundle
```

Layout: each skill keeps its own scripts. `studypack/scripts/` is the course pipeline (registry, hub, rail, sources, bundle); `code-explainer/scripts/` slices code and renders PDFs (`codeslice.py`, `topdf.py`); `research-explainer/assets/` builds and verifies explainer pages and holds the shared theme.

## License

MIT
