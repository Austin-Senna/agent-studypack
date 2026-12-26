import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verify } from '../assets/verify.mjs';

const doc = () => JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
const src = () => readFileSync(new URL('./fixtures/attention.source.txt', import.meta.url), 'utf8');

test('an mcq with four options is rejected', () => {
  const d = doc();
  d.nodes[1].quiz.check[0].options.push({ text: 'None of the above', correct: false, why: 'filler' });
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'MCQ_OPTION_COUNT' && e.nodeId === 'scaled-dot-product'));
});

test('an mcq with two correct answers is rejected', () => {
  const d = doc();
  d.nodes[1].quiz.check[0].options[1].correct = true;
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'MCQ_CORRECT_COUNT'));
});

test('a distractor with no why is rejected', () => {
  const d = doc();
  delete d.nodes[1].quiz.check[0].options[1].why;
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'NO_WHY'));
});

test('a throwaway distractor why is rejected', () => {
  const d = doc();
  d.nodes[1].quiz.check[0].options[1].why = 'wrong';
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'NO_WHY'));
});

test('a correct option without its reason is rejected', () => {
  const d = doc();
  delete d.nodes[1].quiz.check[0].options[0].why;
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'NO_WHY'));
});

test('a leftover cloze is rejected rather than silently dropped', () => {
  const d = doc();
  d.nodes[1].quiz.cloze = { prompt: 'The key dimension is ___.', answers: ['d_k'], explanation: 'x' };
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'QUIZ_FIELD_UNSUPPORTED'));
});

test('a P0 section without a quick-check question is rejected', () => {
  const d = doc();
  d.nodes[1].quiz.check = [];
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'NO_CHECK'));
});

test('a locator absent from the node sources is rejected', () => {
  const d = doc();
  d.nodes[1].sources = [];
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'UNGROUNDED'));
});

test('a stem quoting more than eight words verbatim is rejected', () => {
  const d = doc();
  d.nodes[1].quiz.check[0].stem =
    'We suspect that for large values of d_k, the dot products grow large in magnitude?';
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'VERBATIM'));
});

test('an eight word overlap is allowed', () => {
  const d = doc();
  d.nodes[1].quiz.check[0].stem = 'Why do the dot products grow large in magnitude here?';
  const { errors } = verify(d, src());
  assert.ok(!errors.some(e => e.code === 'VERBATIM'));
});

test('an open question without a model answer is rejected', () => {
  const d = doc();
  delete d.nodes[1].quiz.askAnswer;
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'NO_ASK'));
});

test('a borrowed figure without alt text or credit is rejected', () => {
  const d = doc();
  d.nodes[1].figures = [{ src: 'figures/x.png' }];
  const codes = verify(d, src()).errors.map(e => e.code);
  assert.ok(codes.includes('FIGURE_NO_ALT'));
  assert.ok(codes.includes('FIGURE_NO_CREDIT'));
});

test('a diagram with neither svg nor mermaid is rejected', () => {
  const d = doc();
  d.nodes[1].diagram = { alt: 'x' };
  assert.ok(verify(d, src()).errors.some(e => e.code === 'MISSING_FIELD' && /svg or mermaid/.test(e.message)));
});

test('with images on, a node without any visual is flagged', () => {
  const d = doc();
  d.meta.images = 'full';
  d.nodes[1].diagram = null; d.nodes[1].figures = [];
  assert.ok(verify(d, src()).warnings.some(w => w.code === 'NO_VISUAL' && w.nodeId === d.nodes[1].id));
});

test('a true/false check has exactly True and False, each with a reason', () => {
  const d = doc();
  const why = 'The scores grow with the key dimension, so softmax saturates.';
  d.nodes[1].quiz.check = [{ type: 'tf', stem: 'Scaling matters only for speed.', options: [{ text: 'True', why }, { text: 'False', correct: true, why }] }];
  assert.deepEqual(verify(d, src()).errors, []);
  d.nodes[1].quiz.check[0].options[0].text = 'Yes';
  assert.ok(verify(d, src()).errors.some(e => e.code === 'TF_OPTIONS'));
  d.nodes[1].quiz.check[0].type = 'essay';
  assert.ok(verify(d, src()).errors.some(e => e.code === 'BAD_CHECK_TYPE'));
});

test('a P1 section needs its open question but neither a claim nor a check', () => {
  const d = doc();
  const n = d.nodes[2];
  n.priority = 1;
  n.parent = null;
  delete n.supports;
  delete n.quiz.check;
  assert.deepEqual(verify(d, src()).errors, []);
  delete n.quiz.ask;
  assert.ok(verify(d, src()).errors.some(e => e.code === 'NO_ASK' && e.nodeId === n.id));
});

test('a section under an umbrella needs neither an open question nor a claim', () => {
  const d = doc();
  const n = d.nodes.find(x => x.parent);
  for (const f of ['ask', 'askAnswer']) delete n.quiz[f];
  delete n.supports;
  assert.deepEqual(verify(d, src()).errors, []);
});

test('a passage must be in the source word for word', () => {
  const d = doc();
  d.nodes[1].sources[0].passage = 'the dot products grow large in magnitude';
  assert.deepEqual(verify(d, src()).errors, []);
  d.nodes[1].sources[0].passage = 'the dot products become very big';
  assert.ok(verify(d, src()).errors.some(e => e.code === 'PASSAGE_NOT_FOUND' && e.nodeId === d.nodes[1].id));
});

// --- meta.tutor: how much of the topic is quizzed ---
const stripQuiz = (d, keep = () => false) => { for (const n of d.nodes) if (!keep(n)) delete n.quiz; return d; };
const quizCodes = (d) => verify(d, src()).errors.filter(e => ['NO_ASK', 'NO_CHECK'].includes(e.code)).map(e => `${e.code} ${e.nodeId}`);

test('a full topic, the default, needs a question on every umbrella', () => {
  assert.ok(quizCodes(stripQuiz(doc())).length > 1);
});

test('a topic with the tutor off needs no quiz fields at all', () => {
  const d = stripQuiz(doc());
  d.meta.tutor = 'off';
  assert.deepEqual(verify(d, src()).errors, []);
});

test('a light topic needs a question on its P0 umbrellas only, and still a check on every P0 idea', () => {
  const light = () => {
    const d = doc();
    d.meta.tutor = 'light';
    d.nodes.find(n => n.id === 'positional-encoding').priority = 1; // a P1 umbrella
    return d;
  };
  assert.deepEqual(quizCodes(stripQuiz(light(), n => n.priority === 0)), []);
  assert.deepEqual(quizCodes(stripQuiz(light())), [
    'NO_ASK scaled-dot-product', 'NO_ASK scaled-dot-product', 'NO_CHECK scaled-dot-product', 'NO_CHECK multi-head']);
});

test('a tutor depth that is not off, light or full is rejected', () => {
  const d = doc();
  d.meta.tutor = 'deep';
  assert.ok(verify(d, src()).errors.some(e => e.code === 'BAD_TUTOR'));
});

test('a topic with the tutor off may not keep quiz fields: the page would still show its quick check', () => {
  const d = doc();
  d.meta.tutor = 'off';
  const { errors } = verify(d, src());
  assert.deepEqual(errors.map(e => `${e.code} ${e.nodeId}`), ['QUIZ_WHEN_OFF scaled-dot-product', 'QUIZ_WHEN_OFF multi-head']);
});
