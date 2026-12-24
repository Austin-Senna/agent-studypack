// What Claude is told in Tutor mode: the standing rules, the one move the page picked, and the
// grading call. Pure strings; every decision they carry was made in lib/tutor.js.
import { fitTurns, trimHistory, promptBudget } from './ask.js';

const MAX_ANSWER_CHARS = 2000;
const MAX_SIDE_CONTEXT = 4000;
const TUTOR_HISTORY_TURNS = 8;
const TUTOR_EXCERPT_CHARS = 12000;

export const TUTOR_INSTRUCTIONS = [
  'You are a Socratic tutor beside a study pack. The learner uses the pack as reference; your questions are how they study. You teach by asking questions that make them predict, explain why, find the flaw in a plausible but wrong claim, apply the idea to a new case, or connect two ideas. You do not lecture.',
  '',
  'Hard rules:',
  '- Ask ONE question per message, and end the message on that question. Nothing after it: no hint, no example answer, no encouragement.',
  '- Every message carries a TUTOR DIRECTION block written by the page. It states how the last answer was graded and what your move is. Follow it exactly. Never contradict the grade, never announce a level, a score or a review, and never mention the direction block.',
  '- When the answer was wrong, do not give the right answer unless the direction says to explain.',
  '- No flattery and no praise words. "Not quite: why would X happen if Y were true?" beats "Great try!". Do not credit the learner with insight they did not state.',
  '- Stay grounded. Ask and assert only what the section, the pack or its sources support, and use their exact numbers. Where tools are offered, read_section and read_code let you read any other part of the pack, and search_sources and read_source let you check a source before you rely on it. If the learner raises something none of them covers, say so in a few words. Never invent a claim, a number or an attribution.',
  '- THE SECTION is one topic with everything under it. Ask the best question on the topic as a whole: every part of it is equally fair, and so is a question that connects two parts.',
  '- Prefer questions that cannot be answered by copying a sentence from the section.',
  '- Keep it short: at most three sentences before the question. Plain language.',
  '- Write any math as TeX, $...$ inside a sentence and $$...$$ on a line of its own; the page typesets it. A dollar amount is written \\$5.',
].join('\n');

const DIFFICULTY_NOTES = {
  '-2': 'Much easier: one small step at a time, concrete cases, everyday wording.',
  '-1': 'Easier: smaller steps and concrete cases.',
  0: 'Normal: explanation and prediction questions.',
  1: 'Harder: application to new cases and connections between ideas.',
  2: 'Much harder: edge cases, adversarial cases and transfer.',
};


// What the page tells Claude to do next. One move, stated as an instruction. `seed` is the author's
// own question for the section, which anchors the first one; `asked` is what it was asked before.
export function moveDirective(move, { seed, asked = [], ...opts } = {}) {
  const fresh = ['question', 'review'].includes(move.type) && move.after !== 'harder' && move.after !== 'easier';
  return [
    directiveFor(move, opts),
    fresh && seed ? `If it fits, build the question from the author's prompt for this section: "${seed}"` : '',
    fresh && asked.length ? `They were already asked these about it, so ask something these did not cover:\n${asked.map(q => `- ${q}`).join('\n')}` : '',
  ].filter(Boolean).join(' ');
}

// How a message opens when the tutor leaves a question, by how that question ended.
const LEAVING = {
  correct: 'Grade: CORRECT. Confirm in at most one plain sentence, no praise.',
  missed: 'Grade: WRONG. In one or two sentences state the right answer plainly.',
  skip: 'The learner skipped your last question. Do not answer it, grade it or comment on it.',
};

function directiveFor(move, { title = '', titleOf = (id) => id, weak = [], answer = '' } = {}) {
  const about = `"${title}"`;
  const leaving = [LEAVING[move.after], move.after === 'missed' && answer && `It is: ${answer}`].filter(Boolean).join(' ');
  switch (move.type) {
    case 'complete':
      return `${leaving} Every section is now at the target level. In two or three plain sentences: say so, then name their weakest areas${weak.length ? `, which were: ${weak.join('; ')}` : ' (none were recorded)'}. Do not ask a question.`;
    case 'question':
      if (move.after === 'redirect') return `The learner asked to be questioned on ${about}. Do not grade anything. Ask one question on it.`;
      if (move.after === 'harder' || move.after === 'easier') {
        return `The learner asked for ${move.after} questions. Do not grade anything. Ask about the same idea as your last question again, at the new difficulty.`;
      }
      if (leaving) return `${leaving} Then ask one new question on ${about}, given above as THE SECTION.`;
      return `The learner is ready to start on ${about}. Ask your first question on it.`;
    case 'narrow':
      if (move.after === 'review') {
        return `Grade: WRONG, on an idea from the earlier section ${about} that they had before. Do not give the answer. Ask one narrower question on ${about} that exposes the contradiction in what they said.`;
      }
      if (move.after === 'defense') {
        return `Grade: they did not defend their earlier correct answer on ${about} against your objection. Do not tell them who was right. Ask one narrower question that makes them test the objection against the section's reasoning.`;
      }
      return `Grade: WRONG. Do not give the answer. Ask one narrower question on ${about} that exposes the contradiction in what they said.`;
    case 'probe':
      return `Grade: PARTIAL, vague or incomplete, which does not count as correct. Do not fill in the missing part. Ask one question on ${about} that makes them commit to the part they left out or blurred.`;
    case 'explain':
      return `Grade: WRONG again, after several attempts. Now explain the idea directly in two to four sentences from the section. Then immediately ask one question that re-tests the same idea from a different angle.`;
    case 'devil':
      return `Grade: CORRECT. Do not confirm it. Play devil's advocate: raise one plausible-sounding objection to their answer and ask them to defend it. The objection must be one the section's reasoning can defeat.`;
    case 'review':
      return `${leaving} Then, without announcing a change of topic or a review, ask one question on ${about}, an earlier section, given above as THE SECTION`
        + (move.partner ? ` with "${titleOf(move.partner)}" after it. The question must need both ideas to answer.` : ', from a new angle.');
    case 'reask':
      return `The learner's message was not an attempt at your question. If they asked something, answer it in a sentence or two from the section or sources without giving away the answer to your question. Then ask your open question on ${about} again, reworded.`;
    case 'tell':
      return `The learner said "just tell me". Answer your last question directly in two to four sentences from the section. Then ask one question that re-tests the same idea from a different angle.`;
    case 'example':
      return `The learner asked for an example. Work through ONE concrete example of ${about}, step by step with real values, using the section's own example or problem when it has one. Then ask one question that re-tests the same idea on a different case.`;
    default:
      return `Ask one question on ${about}.`;
  }
}

const notesBlock = (notes) => notes ? `\n\n--- YOUR NOTES ON THE LEARNER (they can see and edit these) ---\n${notes}\n--- END OF NOTES ---` : '';

// What the code notes hold on the section, for asking and for grading alike.
const codeBlock = (code) => code ? `--- ITS CODE NOTES (page | function or section | file:line) ---\n${code}\n--- END OF CODE NOTES ---\n`
  + 'Questions may be about this code as well as the idea: what a function does, why it is written that way, what breaks if a line changes, how the code differs from the paper. Read a function or section with read_code before you ask about it or grade an answer on it, and name the function in backticks.' : '';

// Turn list for one tutor message. Same shape and caps as Ask: a standing lead turn with the
// instructions, the section the NEXT question is about and the source index; the trimmed thread;
// then the learner's message with the page's direction and any retrieved excerpts. `target` and
// `answered` are { title, text, code }; only the target's code is listed.
export function tutorTurns(target, history, learnerText, move, {
  catalog = '', excerpts = '', difficulty = 0, answered = null, notes = '',
  titleOf = (id) => id, weak = [], answer = '', seed = '', asked = [], maxBytes = promptBudget(),
} = {}) {
  const side = answered
    ? `\n\n--- THE SECTION THEIR LAST ANSWER WAS ABOUT ---\n${answered.text.slice(0, MAX_SIDE_CONTEXT)}\n--- END ---`
    : '';
  const direction = `--- TUTOR DIRECTION (from the page, not the learner) ---\n`
    + `${moveDirective(move, { title: target.title, titleOf, weak, answer, seed, asked })}\n`
    + `Difficulty: ${DIFFICULTY_NOTES[difficulty] ?? DIFFICULTY_NOTES[0]}\n--- END OF DIRECTION ---`;
  return fitTurns(({ history, excerpts, code, context }) => {
    const lead = {
      role: 'user',
      content: `${TUTOR_INSTRUCTIONS}${notesBlock(notes)}\n\n--- THE SECTION ---\n${context}\n--- END OF SECTION ---`
        + (code ? `\n\n${codeBlock(code)}` : '') + side
        + (catalog ? `\n\n--- SOURCES (index, label, url) ---\n${catalog}\n--- END OF SOURCES ---` : ''),
    };
    const tail = [String(learnerText ?? '').slice(0, MAX_ANSWER_CHARS), direction,
      excerpts ? `--- SOURCE EXCERPTS ---\n${excerpts.slice(0, TUTOR_EXCERPT_CHARS)}\n--- END OF EXCERPTS ---` : '']
      .filter(Boolean).join('\n\n');
    return [lead, ...history, { role: 'user', content: tail }];
  }, { history: trimHistory(history, TUTOR_HISTORY_TURNS), excerpts, code: target.code, context: target.text }, maxBytes);
}

// Where an "ask me about" that matched no title should go. Its only output is a small JSON object: the
// ref of a section, or what readOffer needs. `sections` is the pack's "ref title" list.
export function findPrompt(about, { sections = '', excerpts = '', maxBytes = promptBudget() } = {}) {
  return fitTurns(({ excerpts, code }) => [{ role: 'user', content: [
    'A learner studying from a pack of pages asked to be questioned on something, and no section title matched their words. Find where it is covered.',
    'Reply with only a JSON object: {"section": string | null, "title": string | null, "points": [string], "question": boolean}.',
    '- "section": the ref of the section that covers it, copied exactly from the list, else null. Covering it means teaching it, not mentioning it. A line of code notes starts with the ref of the section that code belongs to.',
    '- When no section covers it, look for it in the sources: the passages below, then search_sources, with other words for it too, and read_source.',
    '- "title": only when no section covers it and the sources explain it: its name, in two to five words. Else null.',
    '- "points": with a title, two to four short phrases, each one thing questions on it would cover. Only what the sources say enough about to ask and grade on; never from outside knowledge. Else [].',
    '- "question": true when their words are a question that wants an answer, false when they only name a subject.',
    `--- SECTIONS (ref, title) ---\n${code}\n--- END OF SECTIONS ---`,
    excerpts ? `--- SOURCE EXCERPTS ---\n${excerpts}\n--- END OF EXCERPTS ---` : '',
    `THEIR WORDS: ${String(about ?? '').slice(0, MAX_ANSWER_CHARS)}`,
  ].filter(Boolean).join('\n') }], { excerpts, code: sections }, maxBytes)[0].content;
}

// The grading call. Its only output is a small JSON object, read by validateAssessment, readIntent
// and modelAnswer. `sections` is the pack's "ref title" list, for a reader who asks to go elsewhere;
// in a pack too large for one prompt it is cut short, and list_pack has the rest.
export function gradePrompt(section, question, answer, { kind = 'check', paired = false, sections = '', notes = '', maxBytes = promptBudget() } = {}) {
  return fitTurns(({ excerpts, code, context }) => [{ role: 'user', content: [
    'You are grading one answer in a tutoring session on the section below. Be strict: levels are earned.',
    'Reply with only a JSON object: {"intent": "answer" | "question" | "skip" | "redirect:<section ref>", "result": "correct" | "partial" | "wrong" | "offtopic", "teachable": boolean, "misconception": string | null, "answer": string}.',
    '- "intent": "answer" unless the message is not an answer but a question of their own that they want answered ("question"; an attempt worded as a question is still an "answer"), a request to move on ("skip"), or to be asked about another section ("redirect:" and that section\'s ref from the list or list_pack, copied exactly).',
    '- "correct": the answer itself states the idea the question asks for, and nothing in it contradicts the section. Wording does not matter; the idea does.',
    '- "partial": vague, hedged, incomplete, or right for a reason they did not give. Do not credit insight the learner did not express.',
    '- "wrong": states something the section contradicts, or misses the point.',
    '- "offtopic": not an attempt at the question at all, such as a comment. "I don\'t know" is "wrong", not "offtopic".',
    kind === 'defense'
      ? '- The tutor was playing devil\'s advocate against a correct answer. "correct" only if the learner kept the correct position AND gave a reason that defeats the objection. Giving in to the objection is "wrong".'
      : '',
    '- "teachable": true only for a correct answer clear and complete enough that someone else could learn the idea from it.',
    '- "misconception": for partial or wrong, one short clause naming the specific wrong belief the answer shows, else null.',
    '- "answer": the model answer to the tutor\'s question in one or two sentences, from the section.',
    'Judge against the section, its model answer and, where the question is about code, the real code read with read_code. Do not use outside knowledge to mark an answer wrong.',
    notesBlock(notes).trim(),
    `--- SECTION ---\n${context}\n--- END OF SECTION ---`,
    codeBlock(code),
    paired ? 'The question connects the two sections above. Judge it against both.' : '',
    excerpts ? `--- SECTIONS (ref, title) ---\n${excerpts}\n--- END OF SECTIONS ---` : '',
    `TUTOR'S MESSAGE (ends with the question):\n${String(question ?? '').slice(-3000)}`,
    `LEARNER'S ANSWER: ${String(answer ?? '').slice(0, MAX_ANSWER_CHARS)}`,
  ].filter(l => l !== '').join('\n') }], { excerpts: sections, code: section.code, context: section.text }, maxBytes)[0].content;
}
