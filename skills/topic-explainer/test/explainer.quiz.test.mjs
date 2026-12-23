import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { quickCheck, isRight, checkCounts } from '../assets/lib/quiz.js';
import { renderQuickCheck } from '../assets/lib/render.js';

const doc = () => JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
const A = 'scaled-dot-product';

test('grading reads the option picked, and "I don\'t know" is never right', () => {
  const [{ check }] = quickCheck(doc().nodes);
  assert.equal(isRight(check, 0), true);
  assert.equal(isRight(check, 1), false);
  assert.equal(isRight(check, -1), false);
});

test('the quick check takes one question per P0 section that has one', () => {
  const d = doc();
  assert.deepEqual(quickCheck(d.nodes).map(q => q.node.id), [A, 'multi-head']);
  d.nodes.find(n => n.id === A).priority = 1;
  assert.deepEqual(quickCheck(d.nodes).map(q => q.node.id), ['multi-head']);
});

test('the counts are questions answered and answers right', () => {
  const questions = quickCheck(doc().nodes);
  assert.deepEqual(checkCounts(questions, {}), { total: 2, answered: 0, right: 0 });
  assert.deepEqual(checkCounts(questions, { [A]: 0, 'multi-head': -1 }), { total: 2, answered: 2, right: 1 });
});

test('nothing gives the answer away until the reader picks; then every option shows its reason', () => {
  const { nodes } = doc();
  const { check } = quickCheck(nodes)[0];
  const open = renderQuickCheck(nodes, {});
  assert.doesNotMatch(open, /is-correct|option-why/);
  assert.equal((open.match(/data-option="-1">I don't know</g) ?? []).length, 2);
  const missed = renderQuickCheck(nodes, { [A]: 1 });
  assert.equal((missed.match(/class="option-why"/g) ?? []).length, check.options.length);
  assert.match(missed, /is-correct/);
  assert.match(missed, new RegExp(`Not quite\\.</b> <a href="#${A}">Reread: `));
  assert.match(missed, /0 right of 1 answered, 2 in all/);
});
