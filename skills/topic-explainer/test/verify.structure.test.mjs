import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verify } from '../assets/verify.mjs';

const doc = () => JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
const src = () => readFileSync(new URL('./fixtures/attention.source.txt', import.meta.url), 'utf8');

test('the reference fixture passes with no errors', () => {
  const { errors } = verify(doc(), src());
  assert.deepEqual(errors, [], `unexpected errors: ${JSON.stringify(errors, null, 2)}`);
});

test('a node missing required fields is reported', () => {
  const d = doc();
  delete d.nodes[1].hook;
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'MISSING_FIELD' && e.nodeId === 'scaled-dot-product'));
});

test('duplicate node ids are reported', () => {
  const d = doc();
  d.nodes[2].id = 'scaled-dot-product';
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'DUPLICATE_ID'));
});

test('duplicate order values are reported', () => {
  const d = doc();
  d.nodes[2].order = 2;
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'DUPLICATE_ORDER'));
});

test('a parent reference that names no node is reported', () => {
  const d = doc();
  d.nodes[2].parent = 'does-not-exist';
  const { errors } = verify(d, src());
  assert.ok(errors.some(e => e.code === 'BAD_PARENT'));
});

test('errors and warnings are always arrays', () => {
  const { errors, warnings } = verify({ meta: {}, nodes: [] }, '');
  assert.ok(Array.isArray(errors));
  assert.ok(Array.isArray(warnings));
});

test('only P0 and P1 ideas need a formal layer', () => {
  const d = JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
  const background = d.nodes.find(n => n.kind === 'background');
  const core = d.nodes.find(n => n.kind === 'main');
  delete background.spiral.formal;
  delete core.spiral.formal;
  const { errors } = verify(d, readFileSync(new URL('./fixtures/attention.source.txt', import.meta.url), 'utf8'));
  assert.ok(!errors.some(e => e.nodeId === background.id && /formal/.test(e.message)));
  assert.ok(errors.some(e => e.nodeId === core.id && /spiral\.formal/.test(e.message)));
});

test('children do not count toward section kind order', () => {
  const d = doc();
  const child = d.nodes.find(n => n.parent);
  assert.ok(child, 'fixture needs a child node');
  child.kind = 'background';
  const codes = verify(d, src()).errors.map(e => e.code);
  assert.ok(!codes.includes('KIND_ORDER'));
});

test('a background section after a main one fails', () => {
  const d = doc();
  d.nodes.find(n => n.kind === 'background').order = 9;
  const errors = verify(d, src()).errors.filter(e => e.code === 'KIND_ORDER');
  assert.deepEqual(errors.map(e => e.nodeId), ['prereq-dot-product']);
});

test('kind, priority and role must be ones the page knows', () => {
  const d = doc();
  d.nodes[0].kind = 'intro';
  d.nodes[1].priority = 3;
  delete d.nodes[2].priority;
  d.nodes[3].role = 'story';
  const errors = verify(d, src()).errors;
  assert.ok(errors.some(e => e.code === 'BAD_KIND' && e.nodeId === d.nodes[0].id));
  assert.deepEqual(errors.filter(e => e.code === 'BAD_PRIORITY').map(e => e.nodeId), [d.nodes[1].id, d.nodes[2].id]);
  assert.ok(errors.some(e => e.code === 'BAD_ROLE' && e.nodeId === d.nodes[3].id));
});

test('a problem needs a solution and no concrete layer; nothing else may carry one', () => {
  const d = doc();
  const n = d.nodes[3];
  n.role = 'problem';
  delete n.spiral.concrete;
  assert.ok(verify(d, src()).errors.some(e => e.code === 'BAD_SOLUTION' && e.nodeId === n.id));
  n.solution = 'Shift every position by one and compare.';
  assert.deepEqual(verify(d, src()).errors, []);
  n.role = 'example';
  assert.ok(verify(d, src()).errors.some(e => e.code === 'BAD_SOLUTION'));
});
