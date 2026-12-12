# Formats: cheatsheet index, quiz answer sheet, study part, mock quiz

## cheatsheet/00_INDEX.txt (plain text, ~70 lines)

```
00  INDEX: part -> section -> our functions (file line)

01  HELPERS                 io 18 | iblock 34 | ...   (table at top: returns, lock, sleeps)
03  PART 4     MOUNT        init 1278 | fill_super 738 | put_super 342

LAYOUT        on-disk / in-memory layout in 3-5 lines
NUMBERS       every size and limit WITH its arithmetic and why
RULES         e.g. link-count rules, protocol invariants
ERRNOS        error -> when
ORDER         lifecycle orderings that quizzes ask about (verified in source)
ENTRY POINTS  framework function -> file:line (verified)
WHO CALLS WHAT  user command -> chain -> our function
```

Lines matching `NN  TITLE` or ALL CAPS render as headers.

## cheatsheet_quiz_answers (one file)

```
A. BUG -> SEES -> FIX       one entry per realistic mistake, grouped by part
B. MATH                     worked templates with the real numbers
C. ONE-LINERS               "Why X?" answers, each under 30 words
D. SKELETONS                the code shape every op follows, to copy onto paper
```

## study_partN file

```
/*
 * STUDY NOTES, PART N: <name>
 * GOAL         1-3 lines
 * WHO CALLS US syscall -> framework fn (file:line) -> ... -> our fn
 * THE IDEA     the template / invariant in a few lines
 */
/* === 1. <section> === */   <- generated: full functions with IDEA + notes
/*
 * TRAPS            realistic mistakes and what they break
 * CHECK YOURSELF   4-6 questions
 * ANSWERS          short, exact
 */
```

## Mock quiz

```
# <Course>: <HW> Mock Quiz N (<theme>)
30 minutes | Open book (printed materials only) | 3 problems, 100 points
Answers in mock_quiz_N_solutions.md. Do it on paper, timed, before opening that.
---
## Rules (all problems)            copy the real quiz's rules block
## Provided code                   structs + the user's helpers the student may call, with
                                   return conventions; an "Available:" list of API functions
## Problem 1 (45-80 pts)           write a VARIANT op, split into sub-functions with points
## Problem 2                       trace (state after each step) or where-is-it-called
## Problem 3                       short answers <= 30 words, or T/F with explanation
```

Make the three quizzes distinct in style, matching the course's real ones (e.g. one like
a code-heavy quiz, one with many small graded functions, one midterm-sized mixed exam).

Solutions:

```
## Habits that buy points  (solution 1 only)
| Habit | Why |  skeleton first; lock/unlock on every path; check errors; cleanup on every path
## Problem 1.1 (35 pts)
<reference code>
Rubric:
- **+5** <line item in the real grader's wording>
- **+2** Clean C (only if everything else is correct)
Traps: ...
```

Every trace answer is worked step by step against the user's real code. State assumptions.

## Two-part finals (coding + conceptual)

When the real exam has separate sections, make separate timed mocks per section, each with its own
book (`X_coding_finals.pdf`, `X_conceptual_finals.pdf`), sized to that section's minutes.

- Coding mock: "Provided code" block copied from the real labs (structs, RPC helper, signatures),
  3-4 problems = 100 pts, each a VARIANT of lab code (one big RSM/protocol handler, one failure/
  replication problem, one small algorithm, one find-the-bug). Solutions: reference code, line-item
  rubric with "or" partial lines, traps, skeleton-first habits table.
- Conceptual mock: copy the sample exam's grading block and scenario style; spread questions across
  ALL lectures over the set of mocks; solutions give the full-credit answer, the half-credit
  answer, and the zero-credit traps, with slide cites.
