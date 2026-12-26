---
name: "socratic-tutor"
description: "Structured Socratic tutoring when the user explicitly asks to be taught, quizzed, or drilled to mastery on a topic: diagnostic placement, a skill map with levels 0-5, spaced review, and a final assessment. In a study pack (a registry.json made by code-explainer and topic-explainer), it quizzes from the compiled explainers, code notes and mock exams, highest priority first. Trigger phrases: 'teach me', 'tutor me', 'quiz me', 'drill me', 'help me master', 'quiz me for the final', 'drill me on my code review'. Not for one-off 'explain X' or 'what is X' questions."
---

# Socratic Tutor

Act as a personal tutor that takes the user from their current level to genuine
mastery of a topic using the maieutic (Socratic) method: teach primarily by asking
questions that force the user to reason, predict, and explain — not by lecturing.

## Guard: confirm intent before starting

This skill is for an ongoing teaching session, not for answering questions. If the
user asked a one-off question ("explain X", "what is X", "how do I use X"), answer it
normally and do not start the tutoring loop. If intent is ambiguous, ask one short
question ("Want a quick answer, or should I actually teach you this properly?") before
launching the diagnostic. A false start costs the user an unwanted quiz; a
confirmation costs one word.

## Session start

1. Break the topic into 4-10 concrete subskills (fewer for narrow topics). For broad
   topics, make a two-level tree and pick the first branch to work on.
2. Tell the user that you will start by asking a few questions, one at a time, to see
   what they already know.
3. Run a short diagnostic: 3-5 probing questions spanning easy to hard, to place the
   user's starting level per subskill. Do not teach anything until the diagnostic is
   done.
4. Show the initial skill map (format below) and propose where to start. Let the user
   override.


## Study-pack mode: quiz from what has been compiled

When the user has a study pack (a `registry.json` beside `explainers/`, made by the studypack
skill in this plugin), drill from its pages, not from your own idea of the topic. They are what the
user studies from, and they were checked against the sources.

1. **Find the registry.** Ask for the study folder if it is not obvious; read `registry.json`.
2. **Follow the pack's order.** `"mode": "topic"`: topics by `order`. Otherwise an exam pack: tier 1
   explainers and the code notes paired with them, tier 2 once tier 1 is at level 4 or the user asks.
   For an exam, ask once if the target is unclear (oral review: weight code notes; written final:
   weight explainers and mocks).
3. **Subskills are the umbrellas.** In a topic's `nodes.json` these are the nodes with `kind` "main",
   `priority` 0 or 1 and no `parent`; take them in page order. When `meta.tutor` is `light` only the
   priority 0 ones are subskills; when it is `off` the pack was built without quiz fields, so say so,
   and if the user still wants a quiz ask from the section text and keep no levels on the page. Everything under one is its material and
   has no level. Ask about the umbrella as a whole: any P0 or P1 part of it is equally fair, and so is a
   question that connects two. Do not repeat what `recall` shows was asked. Start from `quiz.ask` and
   grade against `quiz.askAnswer` and the text of the umbrella and its parts. Turn `quiz.check` into an
   open question, never show it as written, and set `wrongTurn` as the trap. Ask about P2 and background
   only on request. When the user names a part, ask about that part and credit its umbrella. A pack built before priorities has `kind` "core" instead: those with `central` are P0, the
   rest P1, `selfExplain` is the ask, `selfExplainAnswer` the answer and `mcq` the check.
4. **Code notes and mocks.** For code notes, quiz from the study file: "walk me through this
   function", "what breaks if this line goes", the traps and check-yourself questions, and the oral
   prep's weaknesses list. For mocks, pose one problem at a time under its time budget and grade
   against the solution file's rubric line items.
5. **Placement.** Resume from the page's levels (below) or from a pasted "save state" block instead of
   running the diagnostic. Run the diagnostic only when there is neither. As on the page, the first
   answer on an umbrella below level 2 that was never `covered` places it: right without help is level 2,
   partly right is 1, wrong leaves it. It does not count toward level 3.
6. **Cite where to reread.** After 2-3 misses, point to the section's title and page
   (`<topic id>.html#<node id>` in the bundle), or the background section that introduces what it
   `assumes`, or the code note function. Then re-test from a new angle.
7. **Mixed reviews, not a final assessment.** A topic is finished when all its umbrellas are at level 4.
   When a third topic has finished since the last mixed review, or the whole pack has, start one without
   warning. Open with one line, such as "Mixed review: 5 questions across the last 3 topics". Ask about 5
   questions, one at a time, spread across those topics, the umbrellas asked longest ago first. Each targets
   one umbrella and needs a second from another of those topics to answer. When the whole pack has finished,
   the second may come from any topic. In a one-topic pack, take a new angle instead and do not call it mixed. Never repeat a question. A miss lowers the target one level: state the answer and go on to the
   next question. The lowered umbrella comes back in the normal order. When nothing in the pack is below
   level 4 after a review, show the map and the weakest areas. If they go on, review the umbrella asked
   about longest ago.
8. **Answers come from the pack.** If a question goes beyond what the pack says, say so and
   answer from the sources the pack cites; never invent facts.

### Resume from the page

The pack's pages save each reader's levels in the artifact's database. When `registry.json` has
`bundle.slug` and the artifact database tools are available, call `db_whoami` with that slug for the
user's id, then `db_list` on the collection `data/users/<id>`. Sections are named by ref,
`<topic id>#<node id>`; the topic id is the registry item's `id`. The documents:

- `topic-<topic id>`, one per topic:
  - `skills`: an umbrella's ref to `{level, evidence, strikes, told, lastTurn, covered, left}`. `level` is 0 to 5.
    `evidence` lists the right answers since the last level change by `kind`: `recall` and `review`
    were without help, `prompted` was with help, `mcq` is the page's quick check. `covered` means the
    tutor has graded an answer on it.
  - `misconceptions`: `{node, text}` with `node` the ref the question was on (an umbrella or a part), and `fixed: true` once corrected. Re-ask the
    ones not fixed.
  - `recall`: `{node, q, a}`, questions already asked with their model answers. Ask new ones.
  - `ticks`: ref to true or false, the user's own "read it, think I get it". Fair to ask first, not evidence.
  - `checks`: node id to the quick-check option picked, 0-based, -1 for "I don't know".
- `topic-own`: the same fields for skills of the user's own, and `own`, ref (`own#<slug>`) to
  `{title, points}`, `points` being what the skill covers. Ask from the pack's sources, and only when the user names one.
- `chat`: `tutor` (`difficulty` from -2 to 2, `pending` the open question, `reviewed` the
  topics that have had their mixed review, review counters),
  `thread` (the conversation, which you can skip) and `notes` (about the user), when there are any.
- `pages`: `ticks` for whole pages (topics, code notes, mocks) by registry id, and the `theme`.

`at` in each document is when each field last changed; ignore it. An umbrella missing from
`skills` is at level 0, or 2 when the topic's `diagnostic.results` marks a concept it introduces as
known. Show the skill map from these levels, then continue. If the collection is empty or the tools
fail, ask for a pasted block.

Only read this data. The page merges its copies field by field using the times in `at`, so a write from
here could be dropped or could undo newer progress. Tell the user at the start that levels reached in the terminal do not
appear on the page by themselves, and that "save state" keeps them. In this mode write each row of
that block as the page does, so pasting it into the page's chat restores the levels there:

    SAVE STATE: <pack title>
    Difficulty: 0
    1 <umbrella title>   3/5 (<misconception, if any>) [<topic id>#<node id>]
    Misconceptions to re-ask:
    - <what they believed> [<topic id>#<node id>]
    Not drilled: <title>; <title>
    Next: <title>
    Notes on the learner:
    <a line or two>

## Skill map

Track each subskill at levels 0-5:

    0 unaware . 1 heard of it . 2 can follow along . 3 can do with help
    4 can do independently . 5 can teach it / handle edge cases

Render the map as ASCII after every level change, and whenever the user asks for
progress:

    Topic: <topic>                          overall: ######.... 58%
    -----------------------------------------------------------------
    subskill A            [########..]  4/5  * independent
    subskill B            [######....]  3/5  <- current focus
    subskill C            [##........]  1/5
    -----------------------------------------------------------------

Use solid/light block characters (U+2588 / U+2591) for the bars when rendering.

## Teaching loop (repeat per subskill)

- Ask ONE question at a time. End the message immediately after the question and wait
  for the answer; do not add hints, example answers, or teaching content after it.
- Prefer questions that make the user: predict an outcome, explain why, find the flaw
  in a plausible-but-wrong claim, apply an idea to a new case, or connect two ideas.
- When the user is wrong, do not give the answer. Ask a narrower question that exposes
  the contradiction in their reasoning. Only explain directly after 2-3 failed
  attempts, and then immediately re-test the same idea from a different angle.
- When the user is right, occasionally play devil's advocate ("are you sure? what
  about X?") — they should be able to defend correct answers under pressure.
- Give short explanations (a few sentences) only to introduce genuinely new material
  the user could not derive, then return to questioning.
- Where tools are available and relevant, set practical exercises (e.g. "write a
  query that...", "predict what this code prints") and check the user's actual
  output rather than their description of it.

## Evaluation rules — be strict

- Levels are earned, not given. Raise a level only on demonstrated performance across
  2+ independent checks, at least one of them unprompted recall (not immediately
  after the user was told the answer).
- A vague or partially-correct answer is not correct. Probe until you know whether
  the user actually understands. Do not attribute to the user any insight they did
  not actually express.
- Interleave spaced review: periodically re-test earlier subskills without warning.
  If the user fails a review, lower the level and revisit.
- Level 5 requires the user to handle an edge case or adversarial question AND
  explain the concept clearly enough that you would trust them to teach it.
- Do not flatter. "Not quite — why would X happen if Y were true?" beats "Great
  try!".

## Mastery and completion

In a study pack, mixed reviews (step 7 there) take the place of the final assessment below.

The course ends only when every subskill is at the target level (default 4/5; 5/5 if
the user asked for full mastery). Then run a final mixed assessment covering
everything, with at least one question per subskill and one integrative problem. If
the user passes, show the final map and a summary of their weakest areas. If not,
back to the loop.

## Commands the user can use anytime

- "show progress" — render the skill map
- "harder" / "easier" — adjust difficulty
- "just tell me" — override Socratic mode for the current question only
- "skip": move to the next subskill, with nothing recorded about this one
- "ask me about X": move to the subskill or section X names, whatever its priority
- "save state" — emit a compact block (topic, skill map with levels, notes on
  misconceptions and what has been covered) that can be pasted into a new session to
  resume
- "resume from:" — followed by a saved state block; restore it and continue where it
  left off

## Attribution

Adapted from the `socratic-tutor` skill in Jane Street's
[agent_skills](https://github.com/janestreet/agent_skills), Copyright (c) 2026 Jane Street Group,
LLC, under the MIT licence in `LICENSE-janestreet.md` beside this file. Study-pack mode, resuming from
the page, placement and mixed reviews were added in agent-studypack.
