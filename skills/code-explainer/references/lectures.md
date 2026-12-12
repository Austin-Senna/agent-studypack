# Lecture notes (one file per lecture)

## Preferred: interactive explainers for concepts

For concept material (lectures, and the background a homework assumes before its code), use the
`research-explainer` skill (same plugin): diagrams for every mechanism, spiral explanations
(intuition, concrete, formal), prediction questions and a quiz tutor. The user found dense markdown
tables hard to read for concepts. Keep code in the PDF notes (full annotated functions read better
on paper).

How to run it for a whole course without exhausting the user:
- Ask the scope once (exam-heavy topics first is a good default) and the settings once (depth,
  images, sources = slides + the user's code, no paid research unless asked).
- Batch the diagnostics: one AskUserQuestion with one multiSelect question per explainer
  (at most 3 plain-words statements each, mixed true/false, each naming the section it decides, plus a
  real "I don't know these" option). That option, "not sure" or "haven't seen it" = known:false for
  that whole group.
- Fan out one fresh agent per explainer with a shared brief (settled gates, sources, diagnostic
  results, the core arc), building into `<study>/explainers/<slug>/site`. Agents run
  verify.mjs until it passes; publish the sites as artifacts afterwards.
- Also split any long PDF into topic-sized books (4-5 lectures max each); one 140-page book is
  too big to use.

## Markdown fallback

The user learns best from the HW-notes shape: the goal first, the idea in a few lines, then the
mechanism worked through concretely, then traps and self-check with answers. Apply the same shape
to lectures. Notes teach; they do not summarize slide by slide.

## Fan-out

One agent per lecture, or per pair of lectures on the same topic (e.g. "agreement" + "consensus").
Fresh general-purpose agents with a full brief are cheaper than forks when the parent context is
large. Each brief gives: the slide PDF path(s), the output path(s), this file, the user's code
locations (so "where it shows up in your code" can cite file:line), and the exam format.
Extract slides with `pdftotext -layout`; look at a page image (`pdftoppm -r 70 -f N -l N -png`)
when a slide is a diagram, since the text alone loses it.

## File shape: `lectures/LNN_<topic>.md`

```
# LNN: <Title>
> The one sentence this lecture exists to teach.

## Why this matters        2-4 lines: the problem, what goes wrong without the idea
## Core ideas              table: concept | what it means | tiny example
## How it works            the mechanism step by step; message diagrams in ``` fences;
                           one fully worked example/trace with concrete values
## Compare                 table vs the alternatives (when to use which, cost, guarantees)
## In your code            only real links: HW part, file:line, what our code does differently
## Exam patterns           question shape -> what a full-credit answer contains
## Traps                   misconceptions and near-miss answers that lose points
## Check yourself          5-8 questions, then ## Answers (short, exact)
```

Rules:
- Teach the why. Every definition gets an example; every rule gets the failure it prevents.
- Concise: tables over paragraphs, no slide-by-slide narration, no filler. No em dashes.
- Cite slides as `(L06 s.23)` for anything a grader might check; never invent claims the slides
  and standard literature do not support. Mark material beyond the slides "(beyond the slides)".
- Markdown subset the PDF renderer supports: `#` headings, ``` fences, tables, `code`, **bold**, *italic*,
  `>` quotes, `---`.
- Add a `00_LECTURES.md` map: lecture -> one-line point -> which HW and exam topics it feeds.
