import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { umbrellas, upgrade } from '../assets/lib/schema.js';
import {
  placement, diagnosticLine, weakestAreas, createTutor, skillOf, levelOf, validateAssessment, readIntent, modelAnswer,
  canRaise, nextLevel, askingOrder, nextSection, pickReview, mixedQuestions, applyAssessment, applyPageSignal, openMove, tellMove,
  umbrellaOf, startSection, questionsAsked, difficultyMove, explainAfter, takeTurn, parseCommand, addRecall, skillRows, confirmedCount, targetProgress, LEVEL_NAMES, TARGET_LEVEL, ANSWERS_TO_TARGET,
} from '../assets/lib/tutor.js';
import { TUTOR_INSTRUCTIONS, tutorTurns, gradePrompt, moveDirective } from '../assets/lib/prompts.js';
import { nodeContext } from '../assets/lib/ask.js';
import { buildHtml } from '../assets/build.mjs';

const doc = () => JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
const ids = () => doc().nodes.map(n => n.id);
const sectionOf = (id) => { const n = doc().nodes.find(x => x.id === id); return { title: n.title, text: nodeContext(doc().meta, n) }; };
const A = 'scaled-dot-product';
const B = 'multi-head';
const right = { result: 'correct', teachable: false, misconception: null };
const wrong = { result: 'wrong', teachable: false, misconception: 'thinks scaling prevents overflow' };

// A has been asked about before, so its next answers are ordinary checks, not the placement.
const asked = () => createTutor({ skills: { [A]: { covered: true } } });

// Ask about `id` and feed verdicts, asking about it again whenever the tutor has moved on; returns
// the last step.
function run(start, id, verdicts, { order = ids() } = {}) {
  let step = { tutor: start };
  for (const v of verdicts) {
    if (step.tutor.pending?.node !== id) step = openMove(step.tutor, id);
    step = applyAssessment(step.tutor, v, { order });
  }
  return step;
}

test('state restored from storage is normalized, whatever storage held', () => {
  const t = createTutor({ skills: { x: { level: 99, evidence: [{ kind: 'bogus' }, { kind: 'recall' }] } }, difficulty: 7, pending: { node: 3 } });
  assert.equal(t.skills.x.level, 5);
  assert.deepEqual(t.skills.x.evidence, [{ kind: 'recall' }]);
  assert.equal(t.difficulty, 2);
  assert.equal(t.pending, null);
  assert.deepEqual(createTutor('garbage').recall, []);
  assert.equal(levelOf(createTutor(null), 'missing'), 0);
});

test('a grade that is not exactly the expected shape is no grade', () => {
  assert.equal(validateAssessment(null), null);
  assert.equal(validateAssessment('correct'), null);
  assert.equal(validateAssessment({ result: 'excellent' }), null);
  assert.equal(validateAssessment({ verdict: 'correct' }), null);
  assert.deepEqual(validateAssessment({ result: 'correct', teachable: 'yes', misconception: 'x' }),
    { result: 'correct', teachable: false, misconception: null });
  assert.equal(validateAssessment({ result: 'wrong', misconception: 'a'.repeat(500) }).misconception.length, 160);
});

test('no grade and an off-topic message change nothing and re-ask the open question', () => {
  const opened = openMove(createTutor(), A);
  for (const verdict of [null, { result: 'offtopic', teachable: false, misconception: null }]) {
    const step = applyAssessment(opened.tutor, verdict, { order: ids() });
    assert.equal(step.move.type, 'reask');
    assert.deepEqual(step.changes, []);
    assert.deepEqual(step.tutor.skills[A], opened.tutor.skills[A]);
    assert.equal(step.tutor.turn, 0);
  }
});

test('one right answer never raises a level', () => {
  const step = run(asked(), A, [right]);
  assert.equal(levelOf(step.tutor, A), 0);
  assert.deepEqual(step.changes, []);
});

test('two unprompted right answers raise exactly one level and spend the evidence', () => {
  const step = run(asked(), A, [right, right]);
  assert.deepEqual(step.changes, [{ node: A, from: 0, to: 1 }]);
  assert.equal(levelOf(step.tutor, A), 1);
  assert.deepEqual(skillOf(step.tutor, A).evidence, []);
});

test('the transition does not mutate the state it was given', () => {
  const opened = openMove(asked(), A).tutor;
  const snapshot = structuredClone(opened);
  applyAssessment(opened, right, { order: ids() });
  assert.deepEqual(opened, snapshot);
});

test('a right answer after a miss is prompted, and two prompted answers do not raise', () => {
  // wrong, right (prompted), wrong, right (prompted): two checks, neither unprompted
  const step = run(asked(), A, [wrong, right, wrong, right]);
  assert.deepEqual(skillOf(step.tutor, A).evidence.map(e => e.kind), ['prompted', 'prompted']);
  assert.equal(levelOf(step.tutor, A), 0);
});

test('a right answer straight after "just tell me" is not unprompted recall', () => {
  let step = openMove(asked(), A);
  step = tellMove(step.tutor);
  assert.equal(step.move.type, 'tell');
  step = applyAssessment(step.tutor, right, { order: ids() });
  assert.deepEqual(skillOf(step.tutor, A).evidence.map(e => e.kind), ['prompted']);
  step = run(step.tutor, A, [right]);
  assert.deepEqual(step.changes, [{ node: A, from: 0, to: 1 }], 'the next clean answer is recall and completes the pair');
});

test('wrong answers narrow first and explain only on the third miss, then re-test as prompted', () => {
  const one = run(asked(), A, [wrong]);
  assert.equal(one.move.type, 'narrow');
  const two = run(asked(), A, [wrong, wrong]);
  assert.equal(two.move.type, 'narrow');
  const three = run(asked(), A, [wrong, wrong, wrong]);
  assert.equal(three.move.type, 'explain');
  assert.equal(skillOf(three.tutor, A).told, true);
  const after = applyAssessment(three.tutor, right, { order: ids() });
  assert.deepEqual(skillOf(after.tutor, A).evidence.map(e => e.kind), ['prompted']);
  assert.equal(levelOf(three.tutor, A), 0, 'ordinary misses never lower a level');
});

test('a partial answer is not correct: it is probed and earns nothing', () => {
  const step = run(asked(), A, [{ result: 'partial', teachable: false, misconception: null }]);
  assert.equal(step.move.type, 'probe');
  assert.deepEqual(skillOf(step.tutor, A).evidence, []);
  assert.equal(skillOf(step.tutor, A).strikes, 1);
});

test('"easier" explains one miss sooner', () => {
  assert.equal(explainAfter(0), 3);
  assert.equal(explainAfter(-1), 2);
  let step = openMove(asked(), A);
  step = difficultyMove(step.tutor, -1);
  assert.equal(step.tutor.difficulty, -1);
  assert.equal(step.move.after, 'easier');
  step = applyAssessment(step.tutor, wrong, { order: ids() });
  step = applyAssessment(step.tutor, wrong, { order: ids() });
  assert.equal(step.move.type, 'explain');
});

test('difficulty is clamped and changing it grades nothing', () => {
  let t = openMove(asked(), A).tutor;
  for (let i = 0; i < 5; i++) t = difficultyMove(t, 1).tutor;
  assert.equal(t.difficulty, 2);
  assert.equal(t.turn, 0);
  assert.deepEqual(skillOf(t, A).evidence, []);
});

test('every third unprompted right answer is pushed back on', () => {
  const step = run(asked(), A, [right, right, right]);
  assert.equal(step.move.type, 'devil');
  assert.deepEqual(step.tutor.pending, { node: A, kind: 'defense' });
});

test('an answer abandoned under pressure loses the credit it earned', () => {
  const pushed = run(asked(), A, [right, right, right]); // level 1, one recall banked, devil open
  assert.deepEqual(skillOf(pushed.tutor, A).evidence.map(e => e.kind), ['recall']);
  const caved = applyAssessment(pushed.tutor, wrong, { order: ids() });
  assert.deepEqual(skillOf(caved.tutor, A).evidence, []);
  assert.equal(caved.move.type, 'narrow');
  assert.equal(levelOf(caved.tutor, A), 1, 'a failed defense takes the credit back, not the level');
});

test('a held defense marks the answer it defended and adds no second check', () => {
  const pushed = run(asked(), A, [right, right, right]); // level 1, one recall banked, devil open
  const held = applyAssessment(pushed.tutor, right, { order: ids() });
  assert.deepEqual(held.changes, [], 'one question pushed on is still one check');
  assert.deepEqual(skillOf(held.tutor, A).evidence, [{ kind: 'recall', defended: true }]);
  const next = run(held.tutor, A, [right]);
  assert.deepEqual(next.changes, [{ node: A, from: 1, to: 2 }], 'a second, independent question raises');
});

test('a raise waits on the defense: caving takes the credit back before it is spent', () => {
  const at1 = createTutor({ skills: { [A]: { level: 1, covered: true, evidence: [{ kind: 'prompted' }] } }, rights: 2 });
  const pushed = run(at1, A, [right]); // this recall would raise, but it is the third: devil first
  assert.equal(pushed.move.type, 'devil');
  assert.deepEqual(pushed.changes, []);
  const caved = applyAssessment(pushed.tutor, wrong, { order: ids() });
  assert.equal(levelOf(caved.tutor, A), 1);
  assert.deepEqual(skillOf(caved.tutor, A).evidence, [{ kind: 'prompted' }]);
  const held = applyAssessment(pushed.tutor, right, { order: ids() });
  assert.deepEqual(held.changes, [{ node: A, from: 1, to: 2 }]);
});

test('level 5 needs a defended answer and a teachable one, not just two right answers', () => {
  const at4 = { level: 4, evidence: [{ kind: 'recall' }, { kind: 'recall' }], strikes: 0 };
  assert.equal(canRaise(at4), false);
  assert.equal(canRaise({ ...at4, evidence: [{ kind: 'recall', defended: true }, { kind: 'recall' }] }), false);
  assert.equal(canRaise({ ...at4, evidence: [{ kind: 'recall', defended: true }, { kind: 'recall', teachable: true }] }), true);
  assert.equal(canRaise({ ...at4, evidence: [{ kind: 'recall', defended: true, teachable: true }] }), false, 'still two checks');
  assert.equal(canRaise({ level: 5, evidence: at4.evidence }), false);
});

test('a review comes due on an expanding interval and never for the section in focus', () => {
  const t = createTutor({ turn: 10, lastReviewTurn: 0, skills: {
    a: { level: 1, covered: true, lastTurn: 6 },  // interval 3, overdue 1.33
    b: { level: 2, covered: true, lastTurn: 1 },  // interval 6, overdue 1.5
    c: { level: 3, covered: true, lastTurn: 2 },  // interval 12, not due
    d: { level: 0, covered: true, lastTurn: 9 },  // answered a moment ago
  } });
  assert.equal(pickReview(t, ['a', 'b', 'c', 'd'], 'x'), 'b');
  assert.equal(pickReview(t, ['a', 'b', 'c', 'd'], 'b'), 'a');
  assert.equal(pickReview({ ...t, lastReviewTurn: 9 }, ['a', 'b', 'c', 'd'], 'x'), null, 'reviews are spaced apart');
  const missed = { ...t, skills: { ...t.skills, d: { level: 0, covered: true, lastTurn: 0 } } };
  assert.equal(pickReview(missed, ['a', 'b', 'c', 'd'], 'x'), 'd', 'a section missed at level 0 comes back too');
  assert.equal(pickReview(createTutor(), ['a'], 'x'), null);
});

test('a due review is interleaved after a right answer, and passing it counts as unprompted', () => {
  const start = createTutor({ turn: 9, skills: { [A]: { level: 2, covered: true, lastTurn: 1, evidence: [{ kind: 'prompted' }] } } });
  const step = run(start, B, [right]);
  assert.equal(step.move.type, 'review');
  assert.deepEqual(step.tutor.pending, { node: A, kind: 'review' });
  const passed = applyAssessment(step.tutor, right, { order: ids() });
  assert.deepEqual(passed.changes, [{ node: A, from: 2, to: 3 }]);
  assert.equal(passed.move.type, 'question', 'after the review the tutor goes on to the next section');
});

test('a failed review lowers the level, clears the evidence and revisits the section', () => {
  const start = createTutor({ turn: 9, skills: { [A]: { level: 2, covered: true, lastTurn: 1, evidence: [{ kind: 'recall' }] } } });
  const step = applyAssessment(run(start, B, [right]).tutor, wrong, { order: ids() });
  assert.deepEqual(step.changes, [{ node: A, from: 2, to: 1 }]);
  assert.equal(levelOf(step.tutor, A), 1);
  assert.deepEqual(skillOf(step.tutor, A).evidence, []);
  assert.deepEqual(step.move, { type: 'narrow', node: A, kind: 'check', after: 'review' });
  assert.deepEqual(step.tutor.misconceptions, [{ node: A, text: wrong.misconception }]);
});

test('misconceptions are recorded once each', () => {
  const step = run(createTutor(), A, [wrong, wrong]);
  assert.equal(step.tutor.misconceptions.length, 1);
});

test('the multiple choice counts for one check at most, and never alone', () => {
  const quiz = applyPageSignal(asked(), A, true);
  assert.deepEqual(skillOf(quiz.tutor, A).evidence.map(e => e.kind), ['mcq']);
  assert.deepEqual(quiz.changes, [], 'a quiz signal is not unprompted');
  assert.equal(levelOf(quiz.tutor, A), 0);
  // One unprompted tutor answer plus the quiz credit completes the pair.
  const step = run(quiz.tutor, A, [right]);
  assert.deepEqual(step.changes, [{ node: A, from: 0, to: 1 }]);
});

test('a wrong pick is no evidence, and marks the section as told', () => {
  const skill = skillOf(applyPageSignal(asked(), A, false).tutor, A);
  assert.deepEqual([skill.evidence, skill.told], [[], true]);
});

test('quiz signals stop counting at level 3', () => {
  assert.equal(canRaise({ level: 2, evidence: [{ kind: 'recall' }, { kind: 'mcq' }] }), true);
  assert.equal(canRaise({ level: 3, evidence: [{ kind: 'recall' }, { kind: 'mcq' }] }), false);
});

test('commands are matched whole, never found inside an answer', () => {
  for (const [text, action] of [['Harder', 'harder'], [' just tell me. ', 'tell'], ['show progress', 'progress'], ['save state', 'save'],
    ['Skip', 'skip'], ['why this question?', 'why'], ['show me an example', 'example']]) assert.deepEqual(parseCommand(text), { action });
  assert.deepEqual(parseCommand('Quiz me on multi-head attention'), { action: 'redirect', about: 'multi head attention' });
  assert.equal(parseCommand('it gets harder to train'), null);
  assert.equal(parseCommand(''), null);
});

test('the skill map gives every section its level and what raises it, and counts the confirmed', () => {
  const t = createTutor({ skills: { a: { level: 3, covered: true, evidence: [{ kind: 'recall' }] }, b: { level: 4 } }, misconceptions: [{ node: 'a', text: 'x', fixed: true }] });
  const rows = skillRows(t, ['a', 'b', 'c'].map(ref => ({ ref, title: ref.toUpperCase(), parts: [] })));
  assert.deepEqual([rows[0].level, rows[0].name, rows[0].half, rows[0].text, rows[0].note], [3, 'can do with help', true, 'Level 4: one more right answer', 'fixed: x']);
  assert.equal(rows[2].text, 'Level 2: one right answer without help', 'never asked: the next answer places it');
  assert.equal(confirmedCount(rows), 1);
  assert.equal(LEVEL_NAMES.length, 6);
});

test('progress toward the target moves on every level-up below it, and not past it', () => {
  const at = (...levels) => targetProgress(levels.map(level => ({ level })));
  assert.equal(at(0, 0), 0);
  assert.equal(at(1, 0), 1 / 8);
  assert.equal(at(4, 2), 6 / 8);
  assert.equal(at(5, 4), 1);
  assert.equal(at(), 0);
});

test('what the next level needs follows the evidence rules exactly', () => {
  const skill = (level, ...kinds) => skillOf({ skills: { x: { level, covered: true, evidence: kinds.map(kind => ({ kind })) } } }, 'x');
  assert.deepEqual(nextLevel(skill(0)), { half: false, text: 'Level 1: two right answers, one without help' });
  assert.deepEqual(nextLevel(skill(1, 'prompted')), { half: true, text: 'Level 2: one right answer without help' });
  assert.deepEqual(nextLevel(skill(2, 'mcq')), { half: true, text: 'Level 3: one right answer without help' });
  assert.equal(nextLevel(skill(3, 'mcq')).half, false, 'the quick check no longer counts here');
  assert.match(nextLevel(skill(4)).text, /pushback/);
  assert.equal(nextLevel(skill(5)).text, 'Top level');
});

test('the tutor prompt leads with the rules and the section, and ends on the direction', () => {
  const turns = tutorTurns(sectionOf(A), [], 'because of overflow', { type: 'narrow', node: A, kind: 'check' },
    { catalog: '[0] Paper <u>', excerpts: 'EXCERPT', difficulty: 1, notes: 'NOTES' });
  assert.equal(turns[0].role, 'user');
  assert.ok(turns[0].content.includes(TUTOR_INSTRUCTIONS));
  assert.match(turns[0].content, /Scaled dot-product attention/);
  assert.match(turns[0].content, /\[0\] Paper <u>/);
  const tail = turns.at(-1).content;
  assert.match(tail, /^because of overflow/);
  assert.match(tail, /Grade: WRONG\. Do not give the answer/);
  assert.match(tail, /Difficulty: Harder/);
  assert.match(tail, /EXCERPT/);
  assert.match(turns[0].content, /YOUR NOTES ON THE LEARNER[^\n]*\nNOTES/);
});

test('the rules cover one question, no flattery, grounding and the source tools', () => {
  assert.match(TUTOR_INSTRUCTIONS, /ONE question per message/);
  assert.match(TUTOR_INSTRUCTIONS, /Nothing after it/);
  assert.match(TUTOR_INSTRUCTIONS, /No flattery/);
  assert.match(TUTOR_INSTRUCTIONS, /search_sources and read_source/);
  assert.match(TUTOR_INSTRUCTIONS, /Never invent a claim/);
});

test('history is trimmed, level notes never reach Claude, and a review carries both sections', () => {
  const history = [{ role: 'note', content: 'Level up' }];
  for (let i = 0; i < 12; i++) history.push({ role: 'user', content: 'u' + i }, { role: 'assistant', content: 'a' + i, tier: 'quick' });
  const turns = tutorTurns(sectionOf(A), history, 'answer',
    { type: 'review', node: A, kind: 'review' }, { answered: sectionOf(B) });
  assert.equal(turns.length, 10);
  assert.ok(turns.every(t => t.role === 'user' || t.role === 'assistant'));
  assert.deepEqual(Object.keys(turns[2]), ['role', 'content']);
  assert.match(turns[0].content, /THE SECTION THEIR LAST ANSWER WAS ABOUT/);
  assert.match(turns.at(-1).content, /without announcing a change of topic or a review/);
});

test('every move has a direction', () => {
  for (const type of ['question', 'narrow', 'probe', 'explain', 'devil', 'review', 'reask', 'tell', 'example']) {
    assert.ok(moveDirective({ type }, { title: 'T' }).length > 20, type);
  }
  assert.match(moveDirective({ type: 'explain' }, { title: 'T' }), /re-tests the same idea from a different angle/);
  assert.match(moveDirective({ type: 'devil' }, { title: 'T' }), /Do not confirm it/);
});

test('the grading prompt asks for JSON only, is strict, and tightens for a defense', () => {
  const n = sectionOf(A);
  const p = gradePrompt(n, 'Why divide by sqrt(d_k)?', 'to stop overflow');
  assert.match(p, /Reply with only a JSON object/);
  assert.match(p, /"correct" \| "partial" \| "wrong" \| "offtopic"/);
  assert.match(p, /Do not credit insight the learner did not express/);
  assert.match(p, /LEARNER'S ANSWER: to stop overflow/);
  assert.ok(!/devil's advocate/.test(p));
  assert.match(gradePrompt(n, 'q', 'a', { kind: 'defense' }), /devil's advocate/);
});

test('the skills are the top-level P0 and P1 main sections, in reading order', () => {
  const d = doc();
  assert.deepEqual(umbrellas(d.nodes).map(n => n.id), [A], 'not background, not P2, and nothing under another section');
  d.nodes.find(n => n.id === B).parent = null;
  d.nodes.find(n => n.id === 'positional-encoding').priority = 1;
  assert.deepEqual(umbrellas(d.nodes).map(n => n.id), [A, B, 'positional-encoding']);
});

test('an old document maps once: kinds to priorities, quiz fields to the new ones', () => {
  const old = JSON.parse(readFileSync(new URL('./fixtures/attention.legacy.nodes.json', import.meta.url)));
  const up = upgrade(old);
  assert.deepEqual(up.nodes.map(n => [n.kind, n.priority]), [['background', 1], ['main', 0], ['main', 0], ['main', 2]]);
  const [was, now] = [old, up].map(d => d.nodes.find(n => n.id === A).quiz);
  assert.equal(now.ask, was.selfExplain);
  assert.equal(now.askAnswer, was.selfExplainAnswer);
  assert.equal(now.check[0].type, 'mcq');
  assert.equal(now.check[0].options.find(o => o.correct).why, was.mcq[0].options.find(o => o.correct).why || was.mcq[0].explanation);
  assert.ok(!('predict' in now) && !('mcq' in now));
  assert.equal(upgrade(up), up, 'a new document is left alone');
  delete old.nodes[2].central;
  assert.equal(upgrade(old).nodes[2].priority, 1);
});

test('the diagnostic places a known main section at level 2, never a background one', () => {
  const d = doc();
  d.concepts = { ...d.concepts, attention: { introducedBy: A }, dots: { introducedBy: 'prereq-dot-product' } };
  d.diagnostic = { results: [{ concept: 'attention', known: true }, { concept: 'dots', known: true }, { concept: 'x', known: false }] };
  assert.deepEqual(placement(d, umbrellas(d.nodes)), [A]);
  assert.match(diagnosticLine(d), /knows attention, dots; did not know x/);
});

test('the closing summary names misconceptions first, then the lowest levels', () => {
  const sections = [{ ref: A, title: 'One', parts: [{ ref: 'part', title: 'Part' }] }, { ref: B, title: 'Two', parts: [] }];
  const t = createTutor({ skills: { [A]: { level: 5 }, [B]: { level: 4 } }, misconceptions: [{ node: 'part', text: 'x' }] });
  const weak = weakestAreas(t, sections);
  assert.deepEqual(weak, ['One', 'Two']);
  assert.match(moveDirective({ type: 'complete', after: 'correct' }, { weak }), /weakest areas, which were/);
});

test('the build turns the tutor on by default, and off on request', () => {
  assert.match(buildHtml(doc()), /window\.TUTOR = "on"/);
  assert.match(buildHtml(doc(), null, { tutor: 'off' }), /window\.TUTOR = "off"/);
});

test('the build command takes --tutor in any position and refuses an unknown value', async () => {
  const { execFileSync, spawnSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const fixture = new URL('./fixtures/attention.nodes.json', import.meta.url).pathname;
  const dir = mkdtempSync(join(tmpdir(), 'explainer-tutor-'));
  execFileSync(process.execPath, ['assets/build.mjs', '--tutor', 'off', fixture, dir]);
  assert.match(readFileSync(join(dir, 'index.html'), 'utf8'), /window\.TUTOR = "off"/);
  execFileSync(process.execPath, ['assets/build.mjs', fixture, dir]);
  assert.match(readFileSync(join(dir, 'index.html'), 'utf8'), /window\.TUTOR = "on"/);
  const bad = spawnSync(process.execPath, ['assets/build.mjs', fixture, dir, '--tutor', 'loud']);
  assert.equal(bad.status, 2);
});

test('an answer shown by the page quiz makes the next tutor answer prompted', () => {
  const quizzed = applyPageSignal(asked(), A, false).tutor;
  const step = run(quizzed, A, [right]);
  assert.deepEqual(skillOf(step.tutor, A).evidence, [{ kind: 'prompted' }]);
});

test('the author\'s own prompt seeds a fresh question, never a harder or easier retry', () => {
  assert.match(moveDirective({ type: 'question', after: 'open' }, { title: 'T', seed: 'Why scale?' }), /author's prompt for this section: "Why scale\?"/);
  assert.doesNotMatch(moveDirective({ type: 'question', after: 'harder' }, { title: 'T', seed: 'Why scale?' }), /author's prompt/);
  assert.doesNotMatch(moveDirective({ type: 'narrow' }, { title: 'T', seed: 'Why scale?' }), /author's prompt/);
});

// --- What to ask next ---

const S = (ref, priority, ...parts) => ({ ref, topic: ref.split('#')[0], priority, title: ref, parts: parts.map(p => ({ ref: p, title: p })) });
const PACK = [S('a#1', 1, 'a#1x', 'a#1y'), S('a#2', 0), S('b#1', 0), S('b#2', 1)];
const ctx = { order: ['a#1', 'a#2', 'b#1'], sections: PACK, known: (ref) => PACK.some(s => s.ref === ref) };

test('questions start in the open topic, with ticked sections first, then page order whatever the priority', () => {
  assert.deepEqual(askingOrder(PACK), ['a#1', 'a#2', 'b#1', 'b#2']);
  assert.deepEqual(askingOrder(PACK, { topic: 'b' }), ['b#1', 'b#2', 'a#1', 'a#2']);
  assert.deepEqual(askingOrder(PACK, { topic: 'b', ticks: new Set(['b#2', 'a#2']) }), ['b#2', 'b#1', 'a#2', 'a#1']);
  assert.deepEqual(askingOrder(PACK, { ticks: new Set(['b', 'b#2']) }), ['b#2', 'b#1', 'a#1', 'a#2'], 'a topic ticked on the hub goes first');
  assert.deepEqual(askingOrder(PACK, { topic: 'a', ticks: new Set(['b']) }), ['a#1', 'a#2', 'b#1', 'b#2'], 'after the open one');
});

test('"Quiz me" starts on the umbrella in view until it is at target, then on the next one', () => {
  assert.equal(startSection(createTutor(), 'a#2', ctx), 'a#2');
  assert.equal(startSection(createTutor(), 'a#1y', ctx), 'a#1', 'reading a part starts on the topic around it');
  assert.equal(startSection(createTutor({ skills: { 'a#2': { level: 4 } } }), 'a#2', ctx), 'a#1');
  assert.equal(startSection(createTutor(), null, ctx), 'a#1');
});

test('the next section is one not asked yet, then the one left longest ago, never one at target', () => {
  const t = createTutor({ skills: { 'a#1': { level: 1, left: true, lastTurn: 5 }, 'a#2': { level: 4 } } });
  assert.equal(nextSection(t, ctx.order), 'b#1');
  t.skills['b#1'] = { level: 2, left: true, lastTurn: 3 };
  assert.equal(nextSection(t, ctx.order), 'b#1');
  assert.equal(nextSection(t, ctx.order, 'b#1'), 'a#1');
  assert.equal(nextSection(createTutor({ skills: Object.fromEntries(ctx.order.map(r => [r, { level: 4 }])) }), ctx.order), null);
});

test('one right answer moves on to the next section, and the level can still be earned later', () => {
  const step = applyAssessment(openMove(createTutor({ skills: { 'a#1': { covered: true } } }), 'a#1').tutor, right, ctx);
  assert.deepEqual([step.move.type, step.move.node, step.move.after], ['question', 'a#2', 'correct']);
  assert.equal(skillOf(step.tutor, 'a#1').left, true);
  assert.equal(skillOf(step.tutor, 'a#1').evidence.length, 1);
});

test('once the answer has been given, a second miss moves on instead of drilling', () => {
  const told = tellMove(openMove(createTutor(), 'a#1').tutor);
  assert.equal(told.tutor.pending.kind, 'retest');
  const step = applyAssessment(told.tutor, wrong, ctx);
  assert.deepEqual([step.move.type, step.move.node, step.move.after], ['question', 'a#2', 'missed']);
  assert.equal(levelOf(step.tutor, 'a#1'), 0);
});

test('a skip moves on and records nothing about the answer', () => {
  const step = takeTurn(openMove(createTutor(), 'a#1').tutor, { action: 'skip' }, ctx);
  assert.deepEqual([step.move.node, step.move.after], ['a#2', 'skip']);
  const skill = skillOf(step.tutor, 'a#1');
  assert.deepEqual([skill.level, skill.evidence, skill.covered, step.tutor.turn, step.graded], [0, [], false, 0, undefined]);
});

test('a skip or a redirect written as a message is read by the grader, never graded', () => {
  const open = openMove(createTutor(), 'a#1').tutor;
  const say = (raw) => takeTurn(open, { action: 'answer', raw }, ctx);
  assert.equal(say({ intent: 'skip', result: 'wrong' }).move.after, 'skip');
  const redirected = say({ intent: 'redirect:b#2', result: 'wrong' });
  assert.deepEqual([redirected.move.node, redirected.move.after, redirected.tutor.turn], ['b#2', 'redirect', 0]);
  assert.equal(say({ intent: 'redirect:nope#1', result: 'wrong', answer: 'M' }).graded.result, 'wrong', 'an unknown section is not a redirect');
  assert.equal(readIntent({ intent: 'answer' }, ctx.known), null);
});

test('a section outside the umbrellas can be asked about but never leveled', () => {
  let step = takeTurn(createTutor(), { action: 'redirect', ref: 'b#2' }, ctx);
  for (let i = 0; i < 2; i++) step = openMove(applyAssessment(step.tutor, right, ctx).tutor, 'b#2');
  assert.equal(levelOf(step.tutor, 'b#2'), 0);
});

test('a graded answer goes to the recall list with its model answer, sixty per topic', () => {
  const { graded } = takeTurn(openMove(createTutor(), 'a#1').tutor, { action: 'answer', raw: { ...right, answer: ' The model answer. ' } }, ctx);
  assert.deepEqual(graded, { node: 'a#1', result: 'correct', answer: 'The model answer.' });
  assert.equal(modelAnswer({ answer: 5 }), '');
  let t = addRecall(createTutor(), 'b#1', 'q', 'a');
  for (let i = 0; i < 61; i++) t = addRecall(t, 'a#1', `q${i}`, 'a');
  assert.equal(t.recall.length, 61);
  assert.ok(!t.recall.some(r => r.q === 'q0') && t.recall.some(r => r.node === 'b#1'));
  assert.equal(addRecall(t, 'a#1', 'q5', 'better').recall.filter(r => r.q === 'q5').length, 1);
});

test('an unprompted right answer marks a sticking point fixed instead of forgetting it', () => {
  const missed = run(createTutor(), 'a#1', [wrong], ctx).tutor;
  const prompted = applyAssessment(missed, right, ctx).tutor;
  assert.ok(!prompted.misconceptions[0].fixed);
  assert.equal(run(prompted, 'a#1', [right], ctx).tutor.misconceptions[0].fixed, true);
});

test('a message with no question open is a question of the reader\'s own, and opens nothing', () => {
  const start = createTutor();
  assert.deepEqual(takeTurn(start, { action: 'answer' }, ctx), { tutor: start, move: { type: 'answer' }, changes: [] });
});

test('a question of their own mid-drill is answered, whatever the grader said about it, and changes nothing', () => {
  const open = run(createTutor(), 'a#1', [wrong], ctx).tutor;
  const step = takeTurn(open, { action: 'answer', raw: { intent: 'question', ...wrong } }, ctx);
  assert.deepEqual(step, { tutor: open, move: { type: 'answer' }, changes: [] });
  assert.equal(step.tutor.pending.node, 'a#1');
});

// --- Umbrellas ---

test('a question on a part credits its umbrella, and the notes keep the part', () => {
  const open = takeTurn(createTutor(), { action: 'redirect', ref: 'a#1x' }, ctx);
  assert.equal(open.tutor.pending.node, 'a#1x', 'the reader named this part, so this question is on it');
  const missed = takeTurn(open.tutor, { action: 'answer', raw: { ...wrong, answer: 'M' } }, ctx);
  assert.deepEqual([missed.move.node, missed.graded.node, missed.tutor.misconceptions[0].node], ['a#1x', 'a#1x', 'a#1x']);
  assert.equal(skillOf(missed.tutor, 'a#1').strikes, 1);
  const [row] = skillRows(missed.tutor, PACK);
  assert.equal(row.note, wrong.misconception, 'the umbrella shows what went wrong inside it');
  const got = applyAssessment(missed.tutor, right, ctx);
  assert.deepEqual(skillOf(got.tutor, 'a#1').evidence, [{ kind: 'prompted' }]);
  assert.ok(!('a#1x' in got.tutor.skills), 'a part has no level of its own');
  assert.equal(got.move.node, 'a#2', 'after that one question the tutor goes on with whole umbrellas');
});

test('steering on a part acts on its umbrella', () => {
  const { tutor } = openMove(createTutor(), 'a#1x', 'redirect', ctx);
  assert.equal(skillOf(takeTurn(tutor, { action: 'tell' }, ctx).tutor, 'a#1').told, true);
  assert.equal(takeTurn(tutor, { action: 'skip' }, ctx).move.node, 'a#2');
});

test('the questions already asked on an umbrella are the ones on it and on its parts', () => {
  const t = [['a#1', 'q1'], ['a#1x', 'q2'], ['a#2', 'q3']].reduce((s, [node, q]) => addRecall(s, node, q, 'a'), createTutor());
  assert.deepEqual(questionsAsked(t, 'a#1', PACK), ['q1', 'q2']);
  assert.deepEqual(questionsAsked(t, 'b#1', PACK), []);
  assert.equal(umbrellaOf(PACK, 'z#background'), 'z#background', 'a section under no umbrella is its own');
});

test('a fresh question is told what was asked before; a follow-up on the same idea is not', () => {
  const opts = { title: 'T', asked: ['Why scale?', 'What is a head?'] };
  for (const type of ['question', 'review']) assert.match(moveDirective({ type }, opts), /did not cover:\n- Why scale\?\n- What is a head\?/, type);
  for (const move of [{ type: 'narrow' }, { type: 'tell' }, { type: 'question', after: 'harder' }]) assert.doesNotMatch(moveDirective(move, opts), /Why scale/);
});

// --- Placement: the first graded answer on an umbrella ---

test('a cold right answer places the umbrella at level 2, in one change and with nothing banked', () => {
  const quizzed = applyPageSignal(createTutor(), 'a#1', true).tutor;
  const step = run(quizzed, 'a#1', [right], ctx);
  assert.deepEqual(step.changes, [{ node: 'a#1', from: 0, to: 2 }]);
  assert.deepEqual(skillOf(step.tutor, 'a#1').evidence, []);
  assert.deepEqual([step.move.type, step.move.node], ['question', 'a#2']);
  const next = run(step.tutor, 'a#1', [right], ctx);
  assert.deepEqual(next.changes, [], 'the placement is not the first of the two checks for level 3');
});

test('a wrong quick-check pick does not touch the placement, but "just tell me" still blocks it', () => {
  const picked = applyPageSignal(createTutor(), 'a#1', false).tutor;
  for (const verdict of [right, { ...right, result: 'partial' }, wrong]) {
    assert.deepEqual(run(picked, 'a#1', [verdict], ctx), run(createTutor(), 'a#1', [verdict], ctx), verdict.result);
  }
  const told = applyPageSignal(tellMove(openMove(createTutor(), 'a#1').tutor).tutor, 'a#1', false).tutor;
  assert.deepEqual(applyAssessment(told, right, ctx).changes, []);
  const diagnosed = applyPageSignal(createTutor({ skills: { 'a#1': { level: 2 } } }), 'a#1', false).tutor;
  assert.equal(skillOf(diagnosed, 'a#1').told, true, 'already placed, so the pick counts as it does anywhere else');
});

test('a cold partial answer places at level 1 and is probed; a wrong one places nothing', () => {
  const partial = run(createTutor(), 'a#1', [{ ...right, result: 'partial' }], ctx);
  assert.deepEqual([partial.move.type, partial.changes], ['probe', [{ node: 'a#1', from: 0, to: 1 }]]);
  const missed = run(createTutor(), 'a#1', [wrong], ctx);
  assert.deepEqual([missed.move.type, missed.changes], ['narrow', []]);
  assert.deepEqual(applyAssessment(missed.tutor, right, ctx).changes, [], 'only the first graded answer places');
});

test('what the diagnostic placed is not placed again, and a told answer places nothing', () => {
  const placed = run(createTutor({ skills: { 'a#1': { level: 2 } } }), 'a#1', [right], ctx);
  assert.deepEqual([placed.changes, skillOf(placed.tutor, 'a#1').evidence], [[], [{ kind: 'recall' }]]);
  const told = applyAssessment(tellMove(openMove(createTutor(), 'a#1').tutor).tutor, right, ctx);
  assert.deepEqual([told.changes, skillOf(told.tutor, 'a#1').evidence], [[], [{ kind: 'prompted' }]]);
});

test('a section under no umbrella is never placed', () => {
  assert.deepEqual(run(createTutor(), 'z#background', [right], ctx).changes, []);
});

test('five right answers confirm an umbrella from cold, four when the diagnostic placed it', () => {
  const answersToConfirm = (tutor) => {
    let answers = 0;
    while (levelOf(tutor, 'a#1') < 4) {
      if (tutor.pending?.node !== 'a#1') tutor = openMove(tutor, 'a#1').tutor;
      if (tutor.pending.kind !== 'defense') answers += 1; // a defense is the same question, pushed on
      tutor = applyAssessment(tutor, right, ctx).tutor;
    }
    return answers;
  };
  assert.equal(answersToConfirm(createTutor()), 5);
  assert.equal(answersToConfirm(createTutor({ skills: { 'a#1': { level: 2 } } })), 4);
});

// --- The mixed review ---

// Topics of two umbrellas each. `at(levels)` gives a topic's umbrellas their levels; the one about to
// be raised is at 3 with one right answer banked, so the next right answer finishes its topic.
const topicsOf = (...names) => names.flatMap(t => [S(`${t}#1`, 0), S(`${t}#2`, 1)]);
const mixCtx = (sections) => ({ order: askingOrder(sections), sections, known: (ref) => sections.some(s => s.ref === ref) });
const finishing = (sections, confirmed, last, extra = {}) => createTutor({
  turn: 40, rights: 0, lastReviewTurn: 40, ...extra,
  skills: Object.fromEntries(sections.map(({ ref }, i) => [ref, ref === last ? { level: 3, covered: true, lastTurn: 40, evidence: [{ kind: 'recall' }] }
    : { level: confirmed.includes(ref.split('#')[0]) || ref.split('#')[0] === last.split('#')[0] ? 4 : 1, covered: true, lastTurn: 40 - i }])),
  pending: { node: last, kind: 'check' },
});
const answer = (tutor, verdict, c) => takeTurn(tutor, { action: 'answer', raw: { ...verdict, answer: 'M' } }, c);
const FOUR = topicsOf('a', 'b', 'c', 'd');
const started = () => answer(finishing(FOUR, ['a', 'b'], 'c#2'), right, mixCtx(FOUR));

test('a mixed review starts on the third finished topic, not before, and not again for the same three', () => {
  assert.equal(answer(finishing(FOUR, ['a'], 'b#2'), right, mixCtx(FOUR)).move.type, 'question', 'two finished');
  const { move, tutor } = started();
  assert.deepEqual([move.type, move.starts], ['review', { questions: 5, topics: 3 }]);
  assert.deepEqual(tutor.reviewed, ['a', 'b', 'c']);
  assert.equal(answer(finishing(FOUR, ['a', 'b'], 'c#2', { reviewed: ['a', 'b', 'c'] }), right, mixCtx(FOUR)).move.type, 'question');
});

test('the last topic starts one for whatever is not reviewed yet, paired with topics already reviewed', () => {
  const { move, tutor } = answer(finishing(FOUR, ['a', 'b', 'c'], 'd#2', { reviewed: ['a', 'b', 'c'] }), right, mixCtx(FOUR));
  assert.deepEqual(move.starts, { questions: 2, topics: 1 });
  assert.deepEqual(tutor.pending, { node: 'd#1', partner: 'c#2', kind: 'review' });
  assert.deepEqual(tutor.mixed, [{ node: 'd#2', partner: 'b#2' }]);
});

test('partners come from the finished topics only while the pack is unfinished', () => {
  const { pending, mixed } = started().tutor;
  for (const { partner } of [pending, ...mixed]) assert.notEqual(partner[0], 'd');
});

test('a one-topic pack is reviewed without partners', () => {
  const one = topicsOf('a');
  const { move, tutor } = answer(finishing(one, [], 'a#2'), right, mixCtx(one));
  assert.deepEqual([move.type, move.starts, move.partner], ['review', { questions: 2, topics: 1 }, undefined]);
  assert.deepEqual(tutor.mixed, [{ node: 'a#2' }]);
});

test('a two-topic pack gets one mixed review, at its end, and then the pack is complete', () => {
  const two = topicsOf('a', 'b');
  let step = answer(finishing(two, ['a'], 'b#2'), right, mixCtx(two));
  assert.deepEqual(step.move.starts, { questions: 4, topics: 2 });
  for (let i = 0; i < 3; i++) {
    step = answer(step.tutor, right, mixCtx(two));
    assert.deepEqual([step.move.type, step.move.starts], ['review', null]);
  }
  step = answer(step.tutor, right, mixCtx(two));
  assert.deepEqual([step.move.type, step.tutor.pending, step.tutor.mixed], ['complete', null, null]);
  const again = answer(openMove(step.tutor, 'a#1').tutor, right, mixCtx(two));
  assert.equal(again.move.starts ?? null, null, 'a reviewed pack is not reviewed again');
});

test('targets take turns across the topics, longest ago first, each with a partner from another topic', () => {
  const sections = [...topicsOf('a', 'b', 'c'), S('a#3', 0), S('a#4', 0)];
  const last = { 'a#1': 9, 'a#2': 2, 'a#3': 1, 'a#4': 8, 'b#1': 4, 'b#2': 3, 'c#1': 6, 'c#2': 5 };
  const questions = mixedQuestions(createTutor({ skills: Object.fromEntries(Object.entries(last).map(([ref, lastTurn]) => [ref, { level: 4, lastTurn }])) }), sections);
  assert.deepEqual(questions.map(q => q.node), ['a#3', 'b#2', 'c#2', 'a#2', 'b#1']);
  for (const { node, partner } of questions) assert.notEqual(partner[0], node[0]);
});

test('a miss in a mixed review lowers only its target and goes on to the next question', () => {
  const { tutor } = started();
  const { node, partner } = tutor.pending;
  for (const verdict of [wrong, { ...right, result: 'partial' }]) {
    const step = answer(tutor, verdict, mixCtx(FOUR));
    assert.deepEqual(step.changes, [{ node, from: 4, to: 3 }]);
    assert.equal(levelOf(step.tutor, partner), 4);
    assert.deepEqual([step.move.type, step.move.after, step.tutor.mixed.length], ['review', 'missed', 3]);
    assert.equal(skillOf(step.tutor, node).told, true, 'the reply states the answer');
  }
});

test('a miss on the last question ends the review, and the lowered skill is asked again in order', () => {
  const two = topicsOf('a', 'b');
  let step = answer(finishing(two, ['a'], 'b#2'), right, mixCtx(two));
  while (step.tutor.mixed.length) step = answer(step.tutor, right, mixCtx(two));
  const { node } = step.tutor.pending;
  step = answer(step.tutor, wrong, mixCtx(two));
  assert.deepEqual([step.move.type, step.move.node, step.tutor.mixed], ['question', node, null]);
});

test('a right answer in a mixed review keeps the level, and completes level 5 only by the usual rule', () => {
  const { tutor } = started();
  const { node } = tutor.pending;
  const teachable = { ...right, teachable: true };
  const kept = answer(tutor, teachable, mixCtx(FOUR));
  assert.deepEqual([kept.changes, skillOf(kept.tutor, node).evidence], [[], [{ kind: 'review', teachable: true }]]);
  tutor.skills[node].evidence = [{ kind: 'recall', defended: true }];
  assert.deepEqual(answer(tutor, teachable, mixCtx(FOUR)).changes, [{ node, from: 4, to: 5 }]);
});

test('steering never strands a mixed review', () => {
  const c = mixCtx(FOUR);
  const { tutor } = started();
  const [nextUp] = tutor.mixed;
  const resumes = (step, message) => assert.deepEqual([step.move.type, step.tutor.pending, step.tutor.mixed.length], ['review', { ...nextUp, kind: 'review' }, 3], message);

  const skipped = takeTurn(tutor, { action: 'skip' }, c);
  resumes(skipped, 'skip');
  assert.deepEqual(skipped.changes, []);
  for (const action of ['tell', 'example']) {
    const told = takeTurn(tutor, { action }, c);
    assert.deepEqual([told.tutor.pending, told.tutor.mixed.length], [{ ...tutor.pending, kind: 'retest' }, 4]);
    resumes(answer(told.tutor, right, c), `${action}, then right`);
    resumes(answer(told.tutor, wrong, c), `${action}, then wrong`);
  }
  const redirected = takeTurn(tutor, { action: 'redirect', ref: 'd#1' }, c);
  assert.deepEqual(redirected.tutor.pending, { node: 'd#1', kind: 'check' });
  resumes(answer(redirected.tutor, right, c), 'redirect, then right');
  assert.equal(answer(redirected.tutor, wrong, c).move.type, 'narrow', 'a question they asked for is not a review question');
  assert.equal(takeTurn(tutor, { action: 'answer', raw: { intent: 'question' } }, c).tutor, tutor);
  assert.deepEqual(takeTurn(tutor, { action: 'harder' }, c).tutor.pending, tutor.pending, 'harder keeps the partner');
  assert.deepEqual(answer(tutor, { result: 'offtopic' }, c).tutor.pending, tutor.pending);
});

test('skipping the whole mixed review ends it', () => {
  const two = topicsOf('a', 'b');
  let step = answer(finishing(two, ['a'], 'b#2'), right, mixCtx(two));
  while (step.move.type === 'review') step = takeTurn(step.tutor, { action: 'skip' }, mixCtx(two));
  assert.deepEqual([step.move.type, step.tutor.pending, step.tutor.mixed], ['complete', null, null]);
  assert.match(moveDirective(step.move, {}), /skipped your last question[\s\S]*Do not ask a question/);
});

// A complete, already reviewed pack; `last` is when each umbrella was last asked about.
const complete = (last) => createTutor({
  turn: 9, reviewed: ['a', 'b'], skills: Object.fromEntries(Object.entries(last).map(([ref, lastTurn]) => [ref, { level: 4, covered: true, left: true, lastTurn }])),
});

test('in a complete pack every question is a review of the umbrella asked about longest ago', () => {
  const c = mixCtx(topicsOf('a', 'b'));
  let step = takeTurn(complete({ 'a#1': 9, 'a#2': 6, 'b#1': 2, 'b#2': 4 }), { action: 'start', ref: 'a#1' }, c);
  const asked = [];
  for (let i = 0; i < 5; i++) {
    assert.equal(step.tutor.pending.kind, 'review');
    asked.push(step.tutor.pending.node);
    step = answer(step.tutor, right, c);
  }
  assert.deepEqual(asked, ['b#1', 'b#2', 'a#2', 'a#1', 'b#1']);
});

test('in a complete pack a skip goes to another umbrella, and a miss lowers the level', () => {
  const c = mixCtx(topicsOf('a', 'b'));
  const start = takeTurn(complete({ 'a#1': 9, 'a#2': 6, 'b#1': 2, 'b#2': 4 }), { action: 'start' }, c).tutor;
  assert.equal(takeTurn(start, { action: 'skip' }, c).move.node, 'b#2');
  const missed = answer(start, wrong, c);
  assert.deepEqual([missed.changes, missed.move.type], [[{ node: 'b#1', from: 4, to: 3 }], 'narrow']);
});

test('state saved with a final assessment in it loads, and the final is ignored', () => {
  for (const final of [{ done: true, queue: [] }, { done: false, queue: ['a#2'] }]) {
    const t = createTutor({ skills: { 'a#2': { level: 4 } }, final, pending: { node: 'a#2', kind: 'final' } });
    assert.ok(!('final' in t));
    assert.deepEqual([t.pending, t.mixed, t.reviewed, levelOf(t, 'a#2')], [{ node: 'a#2', kind: 'check' }, null, [], 4]);
    assert.equal(answer(t, right, ctx).move.type, 'question');
  }
});

test('a paired question names both sections, and a missed one states the model answer', () => {
  const direction = moveDirective({ type: 'review', after: 'missed', partner: 'b#1' }, { title: 'T', titleOf: (ref) => `Title ${ref}`, answer: 'Because of X.' });
  assert.match(direction, /Grade: WRONG[\s\S]*It is: Because of X\.[\s\S]*"T"[\s\S]*"Title b#1"[\s\S]*need both ideas/);
  assert.match(moveDirective({ type: 'review', after: 'correct' }, { title: 'T' }), /new angle/);
});

test('the past questions shown to the model are the latest few, each cut short', () => {
  const recall = Array.from({ length: 40 }, (_, i) => ({ node: A, q: `${i} ${'x'.repeat(900)}`, a: 'a' }));
  const asked = questionsAsked(createTutor({ recall }), A, []);
  assert.equal(asked.length, 12);
  assert.ok(asked[11].startsWith('39 ') && asked.every(q => q.length <= 300));
});

// --- Skills of the reader's own ---

const OWN_REF = 'own#x';
const withOwnSkill = (extra = {}) => createTutor({ own: { [OWN_REF]: { title: 'X', points: ['p'] } }, ...extra });

test('a skill of the reader\'s own takes as many right answers as the offer says, by the same rules', () => {
  const ctx = { order: ['a#1'], sections: [{ ref: 'a#1', topic: 'a', title: 'A', parts: [] }] };
  let tutor = withOwnSkill();
  let answers = 0;
  while (levelOf(tutor, OWN_REF) < TARGET_LEVEL && answers < 20) {
    tutor = takeTurn({ ...tutor, rights: 0 }, { action: 'redirect', ref: OWN_REF }, ctx).tutor; // rights: 0 leaves out the devil's advocate
    tutor = takeTurn(tutor, { action: 'answer', raw: { result: 'correct' } }, ctx).tutor;
    answers += 1;
  }
  assert.equal(answers, ANSWERS_TO_TARGET);
});

test('the tutor never goes to a skill of the reader\'s own by itself, and a finished pack is finished without it', () => {
  const sections = [{ ref: 'a#1', topic: 'a', title: 'A', parts: [] }, { ref: 'a#2', topic: 'a', title: 'B', parts: [] }];
  const ctx = { order: ['a#1', 'a#2'], sections };
  const done = { level: 4, covered: true, evidence: [{ kind: 'recall' }] };
  const tutor = withOwnSkill({ turn: 90, skills: { [OWN_REF]: { level: 1, covered: true, left: true }, 'a#1': { ...done, level: 3, lastTurn: 89 }, 'a#2': { ...done, lastTurn: 88 } } });
  assert.equal(startSection(tutor, null, ctx), 'a#1');
  const { move, tutor: next } = applyAssessment({ ...tutor, pending: { node: 'a#1', kind: 'check' } }, { result: 'correct' }, ctx);
  assert.deepEqual([move.type, next.reviewed], ['review', ['a']]);
  for (const q of [move, ...next.mixed]) assert.notEqual(q.node, OWN_REF);
});

test('yes and no answer an offer only while there is one', () => {
  for (const [text, action] of [['Yes', 'accept'], ['yes please!', 'accept'], ['No.', 'decline'], ['no, thanks', 'decline']]) {
    assert.deepEqual(parseCommand(text, { offered: true }), { action });
    assert.equal(parseCommand(text), null);
  }
  assert.equal(parseCommand('no, it divides by the root', { offered: true }), null);
});
