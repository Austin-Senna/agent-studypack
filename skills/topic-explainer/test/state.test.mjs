import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDocs, mergeDocs, stamp, sameDoc, loadOld } from '../assets/lib/storage.js';
import { docNames, readTutor, writeTutor, ticksOf, toggleTick, checksOf, saveCheck, takeOver } from '../assets/lib/state.js';
import { saveState, readSaveState } from '../assets/lib/savestate.js';
import { createTutor, levelOf, skillOf } from '../assets/lib/tutor.js';
import { fakeClaude } from './fake-claude.mjs';

function memory() {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
}
const section = (ref, priority = 0) => ({ ref, topic: ref.split('#')[0], title: `Title ${ref}`, priority, parts: [] });
const TOPICS = [
  { id: 'a', title: 'Topic A', sections: [section('a#1'), section('a#2', 1)], known: ['a#2'] },
  { id: 'b', title: 'Topic B', sections: [section('b#1')], known: [] },
];
const SECTIONS = TOPICS.flatMap(t => t.sections);
const NAMES = docNames(['a', 'b']);
const open = (backing = memory()) => createDocs('pack', NAMES, backing);
const settled = () => new Promise(r => setTimeout(r, 0));

// --- One state for the whole pack ---

test('what one page saves, the pack\'s other pages read: levels, ticks, checks and the conversation', () => {
  const backing = memory();
  const [pageA, hub] = [open(backing), open(backing)];
  writeTutor(pageA, TOPICS, createTutor({ skills: { 'a#1': { level: 3 }, 'b#1': { level: 1 } }, turn: 7, pending: { node: 'b#1', kind: 'check' } }));
  toggleTick(pageA, 'a#1');
  saveCheck(pageA, 'a', '1', 2);
  pageA.set('chat', { thread: [{ role: 'user', content: 'hi' }] });
  hub.reload();
  const tutor = readTutor(hub, TOPICS);
  assert.deepEqual([levelOf(tutor, 'a#1'), levelOf(tutor, 'b#1'), tutor.turn, tutor.pending.node], [3, 1, 7, 'b#1']);
  assert.deepEqual([...ticksOf(hub, TOPICS)], ['a#1']);
  assert.deepEqual(checksOf(hub, 'a'), { 1: 2 });
  assert.equal(hub.get('chat').thread[0].content, 'hi');
  toggleTick(hub, 'a#1');
  assert.equal(ticksOf(hub, TOPICS).size, 0);
  hub.set('pages', { ticks: { b: true, notes: false } });
  assert.deepEqual([...ticksOf(hub, TOPICS)], ['b'], 'a page ticked on the hub too');
});

test('a quick check keeps the first pick only, and says when a pick was the first', () => {
  const backing = memory();
  const [tab, other] = [open(backing), open(backing)];
  assert.equal(saveCheck(tab, 'a', '1', 0), true);
  assert.equal(saveCheck(tab, 'a', '1', 2), false);
  other.reload();
  assert.equal(saveCheck(other, 'a', '1', 2), false, 'nor in another tab');
  assert.deepEqual(checksOf(other, 'a'), { 1: 0 });
});

test('levels saved when the quick check kept its own counts still load', () => {
  const docs = open();
  const old = { level: 2, evidence: [{ kind: 'mcq' }], strikes: 0, told: true, lastTurn: 4, covered: true, left: true, mcqFirst: { 0: true }, mcqDone: true };
  docs.set('topic-a', { skills: { 'a#1': old } });
  const { mcqFirst, mcqDone, ...kept } = old;
  assert.deepEqual(skillOf(readTutor(docs, TOPICS), 'a#1'), kept);
});

test('each topic\'s levels live in its own document, and placement is a start, not an override', () => {
  const docs = open();
  assert.equal(levelOf(readTutor(docs, TOPICS), 'a#2'), 2);
  writeTutor(docs, TOPICS, createTutor({ skills: { 'a#2': { level: 1 }, 'b#1': { level: 1 } }, misconceptions: [{ node: 'b#1', text: 'x' }] }));
  assert.deepEqual(Object.keys(docs.get('topic-a').skills), ['a#2']);
  assert.equal(docs.get('topic-b').misconceptions.length, 1);
  assert.equal(levelOf(readTutor(docs, TOPICS), 'a#2'), 1);
});

test('a level saved on a section now inside an umbrella is dropped, one on the umbrella is kept', () => {
  const topics = [{ ...TOPICS[0], sections: [{ ...section('a#1'), parts: [{ ref: 'a#1x', title: 'Part' }] }], known: [] }];
  const docs = open();
  docs.set('topic-a', { skills: { 'a#1': { level: 3 }, 'a#1x': { level: 4 } }, misconceptions: [{ node: 'a#1x', text: 'm' }] });
  const tutor = readTutor(docs, topics);
  assert.deepEqual(Object.keys(tutor.skills), ['a#1']);
  assert.equal(levelOf(tutor, 'a#1'), 3);
  const back = readSaveState(saveState('P', topics, tutor), createTutor(), topics[0].sections);
  assert.deepEqual(back.tutor.misconceptions, [{ node: 'a#1x', text: 'm' }], 'a note on a part survives a save');
  assert.equal(readSaveState('1 Part   4/5 [a#1x]', createTutor(), topics[0].sections), null, 'its old level does not come back that way');
});

test('state from before the rename is taken over once, under pack-wide ids', () => {
  const backing = memory();
  backing.setItem('research-explainer:old', JSON.stringify({ marked: { 1: true }, tutor: { skills: { 1: { level: 3 } }, misconceptions: [{ node: '1', text: 'm' }] }, chat: [{ role: 'user', content: 'q', extra: 1 }] }));
  const docs = open(backing);
  takeOver(docs, 'a', loadOld('old', backing));
  assert.equal(levelOf(readTutor(docs, TOPICS), 'a#1'), 3);
  assert.deepEqual([...ticksOf(docs, TOPICS)], ['a#1']);
  assert.deepEqual(docs.get('chat').thread, [{ role: 'user', content: 'q' }]);
  toggleTick(docs, 'a#1');
  takeOver(docs, 'a', loadOld('old', backing));
  assert.equal(ticksOf(docs, TOPICS).size, 0, 'the old copy never comes back');
});

// --- Two devices ---

test('two copies merge entry by entry, newest first, whichever side is asked', () => {
  const base = stamp({}, { ticks: { x: true, y: true }, notes: 'old' }, 1);
  const phone = stamp(base, { ticks: { x: false, y: true } }, 5);
  const laptop = stamp(stamp(base, { notes: 'new' }, 3), { ticks: { x: true, y: true, z: true } }, 4);
  for (const merged of [mergeDocs(phone, laptop), mergeDocs(laptop, phone)]) {
    assert.deepEqual(merged.ticks, { x: false, y: true, z: true });
    assert.equal(merged.notes, 'new');
  }
  assert.ok(sameDoc({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 }));
});

test('a change saved here reaches the db, and one made elsewhere reaches the page', async () => {
  const claude = fakeClaude({ stored: { 'topic-a': stamp({}, { ticks: { 'a#2': true } }, 5) } });
  const docs = open();
  let changes = 0;
  docs.onChange(() => { changes += 1; });
  docs.connect((await claude.use('db')).collection('data/users/reader'));
  assert.equal(changes, 1);
  toggleTick(docs, 'a#1');
  await settled();
  assert.deepEqual(claude.docs.get('topic-a').ticks, { 'a#2': true, 'a#1': true });
});

test('nothing is written before the db has confirmed what it holds, and never for ui settings', async () => {
  const writes = [];
  let answer;
  const collection = { onSnapshot: (next) => { answer = next; }, doc: (id) => ({ set: async (d) => { writes.push([id, d]); } }) };
  const snap = (fromCache, stored = {}) => ({ docs: Object.entries(stored).map(([id, d]) => ({ id, data: () => d })), metadata: { fromCache } });
  const docs = open();
  docs.connect(collection);
  toggleTick(docs, 'a#1');
  docs.set('ui', { theme: 'dark' });
  answer(snap(true));
  await settled();
  assert.deepEqual(writes, [], 'a cached answer is not a confirmation');
  answer(snap(false, { 'topic-a': stamp({}, { ticks: { 'a#2': true } }, 1) }));
  await settled();
  assert.deepEqual(writes.map(([id, d]) => [id, d.ticks]), [['topic-a', { 'a#1': true, 'a#2': true }]]);
});

// A db whose writes finish, or fail, only when the test says so.
async function heldDb(docs) {
  const writes = [];
  let tell;
  docs.connect({ onSnapshot: (next) => { tell = next; }, doc: (id) => ({ set: (doc) => new Promise((finish, fail) => { writes.push({ id, doc, finish, fail }); }) }) });
  const hear = (stored) => { tell({ docs: Object.entries(stored).map(([id, d]) => ({ id, data: () => d })), metadata: { fromCache: false } }); return settled(); };
  await hear({});
  return { writes, hear };
}

test('what another device saves while a write is on its way is written back after it, once', async () => {
  const docs = open();
  const { writes, hear } = await heldDb(docs);
  toggleTick(docs, 'a#1');
  await hear({ 'topic-a': stamp({}, { ticks: { 'a#2': true } }, 1) });
  await hear({ 'topic-a': writes[0].doc }); // the write replaced it, and is echoed before it is confirmed
  writes[0].finish();
  await settled();
  assert.deepEqual(writes.map(w => w.doc.ticks), [{ 'a#1': true }, { 'a#1': true, 'a#2': true }]);
  await hear({ 'topic-a': writes[1].doc });
  writes[1].finish();
  await settled();
  assert.equal(writes.length, 2, 'the echo of a write is not a change');
});

test('a snapshot from before a write that is on its way does not repeat the write', async () => {
  const docs = open();
  const { writes, hear } = await heldDb(docs);
  toggleTick(docs, 'a#1');
  await hear({ chat: {} });
  writes[0].finish();
  await settled();
  assert.equal(writes.length, 1);
});

test('a write that failed is tried again on the next change or snapshot, not in a loop', async () => {
  for (const retry of [(docs) => { docs.set('chat', { notes: 'n' }); }, (_, hear) => hear({})]) {
    const docs = open();
    const { writes, hear } = await heldDb(docs);
    toggleTick(docs, 'a#1');
    writes[0].fail(new Error('offline'));
    await settled();
    assert.equal(writes.length, 1, 'not retried by itself');
    await retry(docs, hear);
    const [, again] = writes.filter(w => w.id === 'topic-a');
    assert.deepEqual(again?.doc.ticks, { 'a#1': true });
  }
});

test('a change made while a write was failing is sent at once', async () => {
  const docs = open();
  const { writes } = await heldDb(docs);
  toggleTick(docs, 'a#1');
  toggleTick(docs, 'a#2');
  writes[0].fail(new Error('offline'));
  await settled();
  assert.deepEqual(writes.map(w => w.doc.ticks), [{ 'a#1': true }, { 'a#1': true, 'a#2': true }]);
});

test('without storage or a db the page still keeps its state for the visit', () => {
  const docs = open({ getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } });
  toggleTick(docs, 'a#1');
  assert.deepEqual([...ticksOf(docs, TOPICS)], ['a#1']);
});

// --- Save state ---

test('a saved state restores the levels, sticking points, difficulty and notes it was made from', () => {
  const tutor = createTutor({
    skills: { 'a#1': { level: 3, covered: true }, 'b#1': { level: 4, covered: true } }, difficulty: -1, turn: 6,
    misconceptions: [{ node: 'a#1', text: 'mixes up (x) and [y]' }, { node: 'b#1', text: 'done', fixed: true }],
  });
  const text = saveState('My pack', TOPICS, tutor, 'Wants examples.\nHates jargon.');
  assert.match(text, /^SAVE STATE: My pack/);
  assert.match(text, /1 Title a#1 {3}3\/5 \(mixes up \(x\) and \[y\]\) \[a#1\]/);
  assert.match(text, /Not drilled: Title a#2\nNext: Title a#1/);
  assert.ok(!text.includes('—'), 'no em dashes');
  const back = readSaveState(`resume from:\n${text}`, createTutor(), SECTIONS);
  assert.deepEqual(SECTIONS.map(s => levelOf(back.tutor, s.ref)), [3, 0, 4]);
  assert.deepEqual(back.tutor.misconceptions, tutor.misconceptions);
  assert.equal(back.tutor.difficulty, -1);
  assert.equal(skillOf(back.tutor, 'a#2').covered, false);
  assert.equal(back.notes, 'Wants examples.\nHates jargon.');
});

test('text that names no section of this pack restores nothing', () => {
  assert.equal(readSaveState('SAVE STATE: x\n1 Foo   3/5 [zzz#1]', createTutor(), SECTIONS), null);
  assert.equal(readSaveState('hello', createTutor(), SECTIONS), null);
});

test('a partial paste leaves the sections it does not name alone', () => {
  const { tutor } = readSaveState('SAVE STATE: x\n1 Foo   2/5 [a#1]', createTutor({ skills: { 'b#1': { level: 4 } } }), SECTIONS);
  assert.deepEqual([levelOf(tutor, 'a#1'), levelOf(tutor, 'b#1')], [2, 4]);
});

// --- Skills of the reader's own ---

const own = (...names) => Object.fromEntries(names.map(n => [`own#${n}`, { title: `Own ${n}`, points: [`about ${n}`, 'more [of] it'] }]));

test('two devices that each add a skill of the reader\'s own keep both, with their levels', () => {
  const add = (name, level) => {
    const docs = open();
    writeTutor(docs, TOPICS, createTutor({ own: own(name), skills: { [`own#${name}`]: { level } } }));
    return docs.get('topic-own');
  };
  const [phone, laptop] = [add('x', 2), add('y', 1)];
  for (const merged of [mergeDocs(phone, laptop), mergeDocs(laptop, phone)]) {
    const docs = open();
    docs.set('topic-own', merged);
    const tutor = readTutor(docs, TOPICS);
    assert.deepEqual(tutor.own, own('x', 'y'));
    assert.deepEqual([levelOf(tutor, 'own#x'), levelOf(tutor, 'own#y')], [2, 1]);
  }
});

test('state saved before there were skills of the reader\'s own loads, and nothing is written for them', () => {
  const docs = open();
  docs.set('topic-a', { skills: { 'a#1': { level: 3 } } });
  const tutor = readTutor(docs, TOPICS);
  assert.deepEqual(tutor.own, {});
  writeTutor(docs, TOPICS, tutor);
  assert.deepEqual(docs.get('topic-own'), {});
});

test('a saved state carries the reader\'s own skills, what they cover and their levels, and is not told to go to them next', () => {
  const tutor = createTutor({
    own: own('x', 'y'), skills: { 'own#x': { level: 3, covered: true }, 'a#1': { level: 4 }, 'a#2': { level: 4 }, 'b#1': { level: 4 } },
    misconceptions: [{ node: 'own#x', text: 'm' }],
  });
  const text = saveState('P', TOPICS, tutor);
  assert.match(text, /Next: nothing below the target/);
  const back = readSaveState(text, createTutor(), SECTIONS).tutor;
  assert.deepEqual(back.own, tutor.own);
  assert.deepEqual([levelOf(back, 'own#x'), levelOf(back, 'own#y'), skillOf(back, 'own#y').covered], [3, 0, false]);
  assert.deepEqual(back.misconceptions, tutor.misconceptions);
});
