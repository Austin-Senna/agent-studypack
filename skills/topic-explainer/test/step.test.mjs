import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planStep, keepLive } from '../assets/lib/step.js';
import { createPack, outline, withOwn } from '../assets/lib/pack.js';
import { createTutor, levelOf, skillOf, ANSWERS_TO_TARGET } from '../assets/lib/tutor.js';
import { turnsBytes } from '../assets/lib/ask.js';
import { fakeClaude } from './fake-claude.mjs';

// Two umbrellas, the first with a part under it.
const doc = JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
doc.nodes.find(n => n.id === 'multi-head').parent = null;
Object.assign(doc.nodes.find(n => n.id === 'positional-encoding'), { parent: 'scaled-dot-product', priority: 1 });
const pack = createPack({ topics: [{ ...doc, id: 't' }] });
const { sections } = outline('t', doc);
const A = 't#scaled-dot-product';
const B = 't#multi-head';
const asking = (node, skill = {}) => createTutor({ skills: { [node]: { covered: true, ...skill } }, pending: { node, kind: 'check' } });
const QUESTION = 'Right.\n\nWhy divide by the square root?';

// One turn with a scripted grader; also returns what was sampled along the way.
async function step(tutor, turn, { verdicts = [], said = 'My answer', pack: from = pack, maxBytes } = {}) {
  const claude = fakeClaude({ verdicts });
  const plan = await planStep({
    sample: await claude.use('sample'), pack: from, maxBytes, tutor, turn, said, sections, order: [A, B], here: { ref: B, title: 'Multi-head' }, notes: '', options: {}, status() {},
    history: [{ role: 'user', content: 'Quiz me.' }, { role: 'assistant', content: QUESTION, node: A }],
  });
  return { ...plan, calls: claude.calls, direction: plan.turns?.at(-1).content };
}

test('a right answer is graded against its section, banked, kept for recall, and followed by the next section', async () => {
  const { tutor, node, above, calls, direction } = await step(asking(A), { action: 'answer' }, { verdicts: [{ result: 'correct', answer: 'It keeps the variance at one.' }] });
  assert.match(calls[0].input, /Scaled dot-product attention[\s\S]*Why divide by the square root\?[\s\S]*LEARNER'S ANSWER: My answer/);
  assert.deepEqual(skillOf(tutor, A).evidence, [{ kind: 'recall' }]);
  assert.deepEqual(tutor.recall, [{ node: A, q: 'Why divide by the square root?', a: 'It keeps the variance at one.' }]);
  assert.deepEqual([node, tutor.pending.node, above], [B, B, []]);
  assert.match(direction, /^My answer[\s\S]*Grade: CORRECT/);
});

test('the answer that earns a level is announced above the reply', async () => {
  const { tutor, above, changes } = await step(asking(A, { level: 2, evidence: [{ kind: 'recall' }] }), { action: 'answer' }, { verdicts: [{ result: 'correct' }] });
  assert.equal(levelOf(tutor, A), 3);
  assert.deepEqual(above, [{ role: 'level', node: A, from: 2, to: 3 }]);
  assert.deepEqual(changes, [{ node: A, from: 2, to: 3 }]);
});

test('a miss stays on the section and names the background to reread', async () => {
  const { node, above, direction } = await step(asking(A), { action: 'answer' }, { verdicts: [{ result: 'wrong' }] });
  assert.equal(node, A);
  assert.deepEqual(above, [{ role: 'note', reread: [{ ref: 't#prereq-dot-product', title: pack.byRef.get('t#prereq-dot-product').title }] }]);
  assert.match(direction, /Grade: WRONG/);
});

test('a question asked mid-drill is answered from the section in view, records nothing, and leaves the question open', async () => {
  const before = asking(A, { level: 2, strikes: 1, evidence: [{ kind: 'recall' }] });
  const verdicts = [{ intent: 'question', result: 'wrong', misconception: 'x', answer: 'M' }];
  const { tutor, above, below, turns, direction } = await step(before, { action: 'answer' }, { verdicts, said: 'What is a head?' });
  assert.deepEqual(tutor, before);
  assert.deepEqual([above, below], [[], [{ role: 'note', content: 'Still open: Why divide by the square root?' }]]);
  assert.match(turns[0].content, /still open: "Why divide by the square root\?"[\s\S]*SECTION THEY ARE READING ---[\s\S]*SECTION: Multi-head/);
  assert.match(direction, /^What is a head\?/);
  assert.doesNotMatch(direction, /TUTOR DIRECTION/);
});

test('steering is worded without a grading call, and changes no evidence', async () => {
  const { tutor, node, calls } = await step(asking(A), { action: 'skip' }, { said: 'Skip.' });
  assert.deepEqual([calls, node, skillOf(tutor, A).evidence, tutor.recall], [[], B, [], []]);
});

test('an unreadable grade is no grade; any other failure stops the turn', async () => {
  const { tutor, node, direction } = await step(asking(A), { action: 'answer' }, { verdicts: [{ code: 'invalid_json' }] });
  assert.deepEqual([node, tutor.turn], [A, 0]);
  assert.match(direction, /not an attempt/);
  await assert.rejects(step(asking(A), { action: 'answer' }, { verdicts: [{ code: 'rate_limited' }] }), { code: 'rate_limited' });
});

test('an open question on a section the pack no longer has is dropped, not graded', async () => {
  const { tutor, calls, below } = await step(asking('t#gone'), { action: 'answer' });
  assert.deepEqual([tutor.pending, calls, below], [null, [], []]);
});

test('grading fits the prompt budget however many sections the pack has, and keeps the section it grades', async () => {
  const topics = Array.from({ length: 300 }, (_, i) => ({ ...doc, id: i ? `topic-${i}` : 't' }));
  const { calls } = await step(asking(A), { action: 'answer' }, { verdicts: [{ result: 'correct' }], pack: createPack({ topics }), maxBytes: 40000 });
  assert.ok(turnsBytes([{ content: calls[0].input }]) <= 40000);
  assert.match(calls[0].input, /--- SECTION ---[\s\S]*Scaled dot-product attention[\s\S]*--- SECTIONS[^\n]*\nt#[\s\S]*LEARNER'S ANSWER: My answer$/);
});

test('both calls list the code of the umbrella and say questions may be about it, and it is cut before the section is', async () => {
  const texts = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`fn_${i}`, `/* ---- fn_${i}  (attn.c:${i + 1}) */\nint fn_${i}(void) {}`]));
  const about = Object.fromEntries(Object.keys(texts).map(name => [name, { view: 's01-attn', umbrella: A }]));
  const withCode = createPack({ topics: [{ ...doc, id: 't' }], code: [{ page: 'notes', title: 'Code', topic: 't', texts, about }] });
  const both = async (maxBytes) => {
    const { calls, turns } = await step(asking(A), { action: 'answer' }, { verdicts: [{ result: 'wrong' }], pack: withCode, maxBytes });
    return [calls[0].input, turns[0].content];
  };
  for (const prompt of await both()) {
    assert.match(prompt, /--- END OF SECTION ---[\s\S]*notes \| fn_0 \| attn\.c:1\n[\s\S]*fn_199[\s\S]*about this code as well as the idea/);
    assert.doesNotMatch(prompt, /int fn_0/, 'the text is read with read_code');
  }
  const full = pack.byRef.get(A).node.spiral.formal.slice(-40);
  for (const prompt of await both(8500)) {
    assert.ok(prompt.includes(full), 'the section is whole');
    assert.doesNotMatch(prompt, /fn_199/);
  }
  for (const prompt of (await step(asking(A), { action: 'answer' }, { verdicts: [{ result: 'wrong' }] })).turns) assert.doesNotMatch(prompt.content, /CODE NOTES/);
});

test('what changed elsewhere during the reply is kept, unless this turn changed it too', () => {
  const at = (a, b) => createTutor({ skills: { [A]: { level: a }, [B]: { level: b } } });
  const kept = keepLive(at(2, 1), at(1, 1), at(3, 3));
  assert.deepEqual([levelOf(kept, A), levelOf(kept, B)], [2, 3]);
});

test('both calls get the umbrella with its parts, and the next question is told what was asked', async () => {
  const PART = 't#positional-encoding';
  const tutor = { ...asking(A), recall: [{ node: PART, q: 'Why add positions?', a: 'a' }, { node: B, q: 'Why many heads?', a: 'a' }] };
  const { calls, turns, direction } = await step(tutor, { action: 'answer' }, { verdicts: [{ result: 'correct', answer: 'M' }] });
  assert.match(calls[0].input, /SECTION: Scaled dot-product attention[\s\S]*IDEA: [\s\S]*SECTION: Positional/);
  assert.match(direction, /did not cover:\n- Why many heads\?\n/, 'only what was asked on the umbrella it goes to');
  assert.doesNotMatch(direction, /Why add positions|author's prompt/);
  const back = await step({ ...asking(B), recall: tutor.recall }, { action: 'redirect', ref: A });
  assert.match(back.turns[0].content, /--- THE SECTION ---[\s\S]*SECTION: Scaled dot-product attention[\s\S]*SECTION: Positional/);
  assert.match(back.direction, /did not cover:\n- Why add positions\?/);
});

// Two topics from the same document, `u` the last to finish.
const two = createPack({ topics: [{ ...doc, id: 't' }, { ...doc, id: 'u' }] });
const twoSections = ['t', 'u'].flatMap(id => outline(id, doc).sections);
const finished = (last, extra) => createTutor({
  turn: 9,
  skills: Object.fromEntries(twoSections.map(({ ref }, i) => [ref, { level: ref === last ? 3 : 4, covered: true, lastTurn: i, evidence: [{ kind: 'recall' }] }])),
  pending: { node: last, kind: 'check' }, ...extra,
});
async function stepOfTwo(tutor, verdicts) {
  const claude = fakeClaude({ verdicts });
  const plan = await planStep({
    sample: await claude.use('sample'), pack: two, tutor, turn: { action: 'answer' }, said: 'My answer', sections: twoSections, order: twoSections.map(s => s.ref),
    here: { ref: 'u#multi-head', title: 'Multi-head' }, notes: '', options: {}, status() {}, history: [{ role: 'user', content: 'Quiz me.' }, { role: 'assistant', content: QUESTION, node: A }],
  });
  return { ...plan, calls: claude.calls, direction: plan.turns.at(-1).content };
}

test('a mixed review opens with one line, and its question and grade get both sections', async () => {
  const recall = [{ node: 't#scaled-dot-product', q: 'Why scale?', a: 'a' }, { node: 'u#scaled-dot-product', q: 'Why sum?', a: 'a' }];
  const opened = await stepOfTwo(finished('u#multi-head', { recall }), [{ result: 'correct' }]);
  assert.deepEqual(opened.above.map(n => n.content ?? n.role), ['level', 'Mixed review: 4 questions across the last 2 topics']);
  assert.deepEqual(opened.tutor.pending, { node: 't#scaled-dot-product', partner: 'u#scaled-dot-product', kind: 'review' });
  assert.match(opened.turns[0].content, /--- THE SECTION ---[\s\S]*SECTION: Scaled dot-product[\s\S]*SECTION: Scaled dot-product[\s\S]*--- END OF SECTION ---/);
  assert.match(opened.direction, /did not cover:\n- Why scale\?\n- Why sum\?/);
  const missed = await stepOfTwo(opened.tutor, [{ result: 'wrong', answer: 'It keeps the variance at one.' }]);
  assert.match(missed.calls[0].input, /SECTION: Scaled dot-product[\s\S]*SECTION: Scaled dot-product[\s\S]*connects the two sections above/);
  assert.match(missed.direction, /Grade: WRONG[\s\S]*It is: It keeps the variance at one\./);
  assert.equal(missed.above.some(n => /Mixed review/.test(n.content)), false, 'only the first question is introduced');
});

test('the line that opens a review says "mixed" only when the questions are', async () => {
  const last = await stepOfTwo(finished('u#multi-head', { reviewed: ['t'] }), [{ result: 'correct' }]);
  assert.equal(last.above.at(-1).content, 'Mixed review: 2 questions on the last topic and earlier ones');
  const alone = await step(createTutor({
    skills: { [A]: { level: 4, covered: true }, [B]: { level: 3, covered: true, evidence: [{ kind: 'recall' }] } }, pending: { node: B, kind: 'check' },
  }), { action: 'answer' }, { verdicts: [{ result: 'correct' }] });
  assert.equal(alone.above.at(-1).content, 'Review: 2 questions on this topic');
});

test('a mixed review passes over a question on a section the pack no longer has', async () => {
  const mixed = [{ node: 't#gone' }, { node: 't#multi-head', partner: 'u#gone' }, { node: 'u#multi-head' }];
  const { tutor } = await stepOfTwo(finished('u#multi-head', { mixed, reviewed: ['t', 'u'], pending: { node: A, kind: 'review' } }), [{ result: 'correct' }]);
  assert.deepEqual([tutor.pending.node, tutor.mixed], ['u#multi-head', []]);
});

// --- Something no title matches ---

const SOURCES = [{ label: 'Dropout paper', text: 'Dropout drops units at random during training. At test time the weights are scaled by the keep probability.' }];
const withSources = createPack({ topics: [{ ...doc, id: 't' }], sources: SOURCES });
const DROPOUT = { section: null, title: 'Dropout', points: ['which units are dropped', 'how weights are scaled at test time'], question: false };
const about = (words, verdict, from = withSources, tutor = createTutor()) => step(tutor, { action: 'redirect', about: words }, { verdicts: [verdict], pack: from });

test('what no title matches goes to the section the model names, and a ref the pack does not have is never followed', async () => {
  const { tutor, node, calls } = await about('several attention layers side by side', { section: B });
  assert.deepEqual([node, tutor.pending.node], [B, B]);
  assert.match(calls[0].input, /several attention layers side by side/);
  assert.match(calls[0].input, new RegExp(`${B} Multi-head`));
  const { lines, turns } = await about('something', { section: 't#made-up', title: null });
  assert.deepEqual([turns, lines.length, lines[0].offer], [undefined, 1, undefined]);
});

test('the model is told which section each code note belongs to', async () => {
  const from = createPack({ topics: [{ ...doc, id: 't' }], code: [{ page: 'notes', title: 'Code', topic: 't', texts: { softmax: '/* ---- softmax  (a.c:4) */' }, about: { softmax: { view: 's01', umbrella: A } } }] });
  const { calls } = await about('the c function', { section: A }, from);
  assert.match(calls[0].input, new RegExp(`${A} code: softmax`));
});

test('what only the sources cover is offered: what it would cover and how long it takes, with nothing created', async () => {
  const { lines: [offer], turns, tutor, calls } = await about('dropout', DROPOUT);
  assert.deepEqual([turns, tutor, calls.length], [undefined, undefined, 1]);
  assert.match(offer.content, /Dropout[\s\S]*- which units are dropped\n- how weights are scaled at test time/);
  assert.match(offer.content, new RegExp(`[Aa]bout ${ANSWERS_TO_TARGET} questions`));
  assert.equal(offer.offer.ref, 'own#dropout');
});

test('nothing in the sources means no offer, whatever title the model gives', async () => {
  for (const [verdict, from] of [[{ section: null, title: null }, withSources], [DROPOUT, pack]]) {
    const { lines } = await about('dropout', verdict, from);
    assert.deepEqual(lines, [{ role: 'note', content: "The pack's sources have nothing on that." }]);
  }
  await assert.rejects(about('dropout', { title: 'Dropout', points: [] }), { code: 'invalid_json' }, 'an offer that says nothing is not made');
});

test('yes creates the skill and asks from the sources, and its answers are graded against them and level it', async () => {
  const { lines: [{ offer }] } = await about('dropout', DROPOUT);
  const first = await step(createTutor(), { action: 'accept', offer }, { pack: withSources });
  assert.deepEqual(first.tutor.own, { 'own#dropout': { title: 'Dropout', points: DROPOUT.points } });
  assert.equal(first.tutor.pending.node, 'own#dropout');
  assert.match(first.turns[0].content, /--- THE SECTION ---[\s\S]*which units are dropped[\s\S]*scaled by the keep probability[\s\S]*--- END OF SECTION/);
  const answered = await step(first.tutor, { action: 'answer' }, { pack: withOwn(withSources, first.tutor), verdicts: [{ result: 'correct', answer: 'M' }] });
  assert.match(answered.calls[0].input, /--- SECTION ---[\s\S]*scaled by the keep probability[\s\S]*--- END OF SECTION/);
  assert.equal(levelOf(answered.tutor, 'own#dropout'), 2);
  assert.equal(answered.node, A, 'then back to the pack');
});

test('no creates nothing, answers a question they had, and restates the one still open', async () => {
  const before = asking(A);
  const still = [{ role: 'note', content: 'Still open: Why divide by the square root?' }];
  const offer = { ref: 'own#dropout', title: 'Dropout', points: DROPOUT.points, about: 'why does dropout scale the weights', question: true };
  const plain = await step(before, { action: 'decline', offer: { ...offer, question: false } }, { pack: withSources });
  assert.deepEqual([plain.lines, plain.calls], [still, []]);
  const asked = await step(before, { action: 'decline', offer }, { pack: withSources, said: 'No.' });
  assert.deepEqual([asked.tutor, asked.below], [before, still]);
  assert.match(asked.turns.at(-1).content, /why does dropout scale the weights[\s\S]*scaled by the keep probability/);
});
