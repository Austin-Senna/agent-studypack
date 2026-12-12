# Oral code review prep

An oral review is not a paper quiz: the examiner points at the user's code and asks them to
explain it, justify choices, predict behavior under failures, and sometimes modify it live.
The prep pack shifts from "look it up" to "say it out loud in 60 seconds".

## Deliverables

1. **Walkthrough script** (`oral_walkthrough.md`): the 3-5 minute tour the user gives if asked
   "walk me through your design". Components, data flow, the one or two key invariants, where
   each lives in the code (file:line). Written as speakable bullet points, not prose.
2. **Annotated code** (reuse the study-notes generator): full functions with IDEA blocks that
   answer "why this way and not the obvious alternative".
3. **Question bank** (`oral_questions.md`): grouped by component. For each question:
   the short answer (2-4 sentences, what to say), the code location to point at, and the
   likely follow-up. Cover:
   - Design: why this structure / protocol / data layout; alternatives considered; tradeoffs.
   - Invariants: what must always hold, where it is enforced, what breaks if violated.
   - Concurrency: what each lock protects, lock order, what can block while holding it,
     races you thought about.
   - Failure (distributed systems): crash / restart / partition / message loss, duplication,
     reordering, delay; what state is persisted and when; what happens to in-flight requests;
     leader changes; stale reads; idempotence and retries; timeouts and their values.
   - Correctness arguments: why a specific scenario is safe (walk an interleaving).
   - Performance: hot paths, batching, what dominates latency, how it scales.
   - Testing: what the tests cover, what they do not, a bug found and how.
   - Known weaknesses: be honest ones first; examiners reward knowing the limits.
4. **Scenario traces** (`oral_scenarios.md`): 5-8 concrete timelines ("leader crashes after
   appending but before replying") with the state of each node after each step, worked
   against the user's actual code.
5. **Live-change drills**: 3-5 small modifications an examiner might ask for ("make reads
   linearizable", "add a timeout", "handle duplicate requests"), with where the change goes
   and the code, so the user has done each once before.

## Rules

- Ground every answer in a file:line of the user's code. If the code does not handle a case,
  say so plainly in the answer and give the fix; never paper over it.
- Answers are spoken: short sentences, the claim first, then the reason.
- Flag anything in the code that looks like a real bug before the review, separately, so the
  user can decide whether to fix it or prepare to explain it.
