import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../assets/app.js';
import { startChat } from '../assets/chat.js';
import { outline } from '../assets/lib/pack.js';
import { createTutor, levelOf } from '../assets/lib/tutor.js';
import { fakeClaude } from './fake-claude.mjs';
import { element } from './fake-dom.mjs';

const doc = () => JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
const image = () => new File(['x'], 'working.png', { type: 'image/png' });

// A topic page, or with `bundle` a page of a pack whose open view is `view`.
async function open(fake, { stored = new Map(),  here = { ref: null, title: 'A page', text: '' }, nodes = doc(), bundle = null, view = null } = {}) {
  const claude = fakeClaude(fake);
  Object.assign(globalThis, {
    window: bundle ? { PACK: bundle, claude } : { NODES: nodes, claude }, innerWidth: 1400, addEventListener() {},
    matchMedia: () => ({ matches: true }), CustomEvent: class {}, cancelAnimationFrame() {},
    document: Object.assign(element(), { documentElement: element(), body: element(), createElement: element, dispatchEvent() {} }),
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) } });
  if (bundle) Object.assign(document.querySelector('.view.on').dataset, { v: view });
  if (bundle) Object.assign(document.querySelector('.view.on, main'), { innerText: 'Notes' });
  const app = createApp();
  if (!bundle) app.here = () => here;
  await startChat(app);
  const [panel] = document.body.children;
  const input = panel.querySelector('[data-input]');
  const send = (text) => { input.value = text; return panel.querySelector('[data-form]').fire('submit'); };
  return { app, claude, stored, panel, input, send, thread: panel.querySelector('[data-thread]'), attached: panel.querySelector('[data-attached]') };
}

test('a send that fails gives the text and the images back, and the retry carries both', async () => {
  const { claude, panel, input, send, thread, attached } = await open({ replies: ['A question?', { code: 'upstream_error' }, 'Next question?'], verdicts: [{ result: 'correct' }, { result: 'correct' }] });
  await send('Quiz me on multi-head attention');
  const before = thread.childElementCount;
  await input.fire('paste', { clipboardData: { files: [image()] } });
  await send('My answer');
  assert.equal(input.value, 'My answer');
  assert.equal(attached.childElementCount, 1);
  assert.deepEqual(thread.children.slice(before).map(e => e.className), ['turn err'], 'the unsent message is in the input, not in the thread as well');
  await panel.querySelector('[data-form]').fire('submit');
  assert.equal(claude.calls.at(-1).options.images.length, 1);
  assert.equal(input.value, '');
  assert.equal(attached.childElementCount, 0);
});

test('what was typed while a send was failing is kept after the text that comes back', async () => {
  const { input, send } = await open({ replies: [{ code: 'rate_limited' }] });
  const sending = send('First');
  input.value = 'Second';
  await sending;
  assert.equal(input.value, 'First\nSecond');
});

test('before a question is open, the header names the section the tutor then asks about', async () => {
  const about = (panel) => panel.querySelector('[data-chat-about]').innerHTML;
  const id = doc().meta.slug;
  const nodes = doc();
  Object.assign(nodes.nodes.find(n => n.id === 'positional-encoding'), { priority: 1 }); // a second umbrella
  for (const [where, here, expected] of [
    ['a page that is not a topic', { ref: null, title: 'Study hub' }, 'scaled-dot-product'],
    ['an umbrella', { ref: `${id}#positional-encoding`, title: 'Positions' }, 'positional-encoding'],
    ['a part of an umbrella', { ref: `${id}#multi-head`, title: 'Multi-head' }, 'scaled-dot-product'],
    ['a background section', { ref: `${id}#prereq-dot-product`, title: 'Dot product' }, 'scaled-dot-product'],
  ]) {
    const { app, panel, send } = await open({}, { here, nodes });
    assert.match(about(panel), new RegExp(`^Starts with: <a href="#${expected}">`), where);
    await send('Quiz me');
    assert.equal(app.tutor().pending.node, `${id}#${expected}`, where);
    assert.match(about(panel), new RegExp(`^Asking about: <a href="#${expected}">`), where);
  }
});

test('a theme picked on one page reaches the others through the reader\'s own state, even without localStorage', async () => {
  const { app, claude } = await open({});
  app.docs.set('pages', { theme: 'dark' });
  assert.equal(document.documentElement.dataset.theme, 'dark');
  await new Promise(r => setTimeout(r, 0));
  await open({ stored: Object.fromEntries(claude.docs) }); // another page: nothing in its localStorage
  await new Promise(r => setTimeout(r, 0));
  assert.equal(document.documentElement.dataset.theme, 'dark');
});

test('a pack page written without a theme button gets one that works, and a page with one keeps it', () => {
  const pack = { key: 'k', title: 'P', page: 'sources', topics: [outline('t', doc())] };
  for (const own of [null, element()]) {
    Object.assign(globalThis, {
      window: { PACK: pack }, addEventListener() {}, dispatchEvent() {}, matchMedia: () => ({ matches: false }),
      document: Object.assign(element(), { documentElement: element(), body: element(), createElement: element, querySelector: () => own }),
    });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem() {} } });
    createApp();
    assert.equal(document.body.childElementCount, own ? 0 : 1);
    const button = own ?? document.body.children[0];
    button.fire('click');
    assert.equal(document.documentElement.dataset.theme, 'dark');
  }
});

test('typed "save state" prints a block that restores when pasted back, and progress opens on request', async () => {
  const { app, panel, send, thread } = await open({});
  const ref = `${doc().meta.slug}#scaled-dot-product`;
  app.saveTutor(createTutor({ skills: { [ref]: { level: 3, covered: true } } }));
  await send('save state');
  const block = thread.children.at(-1).querySelector('[data-body]').innerHTML;
  assert.match(block, /SAVE STATE:[\s\S]*3\/5/);
  app.saveTutor(createTutor());
  await send(block.replace(/<[^>]+>/g, ''));
  assert.equal(levelOf(app.tutor(), ref), 3);
  const sheet = panel.querySelector('[data-sheet-body]');
  sheet.hidden = true; // as the markup has it
  await send('show progress');
  assert.equal(sheet.hidden, false);
  assert.match(sheet.innerHTML, /data-level="3"/);
});

test('one conversation: a question mid-drill is answered, and the next answer is graded on the question still open', async () => {
  const { app, claude, send, thread } = await open({
    replies: ['Think about size.\n\nWhy divide by the square root?', 'A softmax turns scores into weights.', 'Next?'],
    verdicts: [{ intent: 'question', result: 'wrong' }, { intent: 'answer', result: 'correct', answer: 'M' }],
  });
  await send('Quiz me');
  const { pending } = app.tutor();
  await send('What is a softmax?');
  assert.deepEqual(app.tutor().pending, pending);
  assert.equal(app.tutor().turn, 0);
  assert.equal(thread.children.at(-1).innerHTML, 'Still open: Why divide by the square root?');
  await send('Why this question?');
  await send('Large dot products saturate it.');
  const graded = claude.calls.filter(c => c.json).at(-1).input;
  assert.match(graded, /TUTOR'S MESSAGE[^\n]*\nThink about size\.\n\nWhy divide by the square root\?\n/);
  assert.equal(app.tutor().recall[0].q, 'Why divide by the square root?');
});

test('a part named by the reader is asked about by name, and its umbrella gets the level', async () => {
  const { app, panel, send } = await open({ replies: ['Why many heads?', 'Next?'], verdicts: [{ result: 'correct', answer: 'M' }] });
  const id = doc().meta.slug;
  await send('Ask me about multi-head attention');
  assert.match(panel.querySelector('[data-chat-about]').innerHTML, /^Asking about: <a href="#multi-head">Multi-head attention</);
  await send('Each head looks for something else.');
  assert.deepEqual(app.rows(id).map(r => [r.ref, r.level]), [[`${id}#scaled-dot-product`, 2]]);
  assert.equal(app.tutor().recall[0].node, `${id}#multi-head`);
});

test('on code notes the tutor starts with the umbrella of the section in view, else in the paired topic, and links the code it names', async () => {
  const nodes = doc();
  Object.assign(nodes.nodes.find(n => n.id === 'positional-encoding'), { priority: 1 });
  const [first, second] = ['t#scaled-dot-product', 't#positional-encoding'];
  const code = [{ page: 'notes', title: 'Code', topic: 't', texts: { encode: '/* ---- encode  (a.c:4) */' }, about: { encode: { view: 's02-a', umbrella: second } } }];
  const PACK = { key: 'k', title: 'P', page: 'notes', pairs: 't', views: { 's02-a': second }, topics: [outline('basics', doc()), outline('t', nodes)] };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ topics: [{ ...doc(), id: 'basics' }, { ...nodes, id: 't' }], code }) });
  for (const [view, node, about] of [['s02-a', second, 't.html#positional-encoding'], ['contents', first, 't.html#scaled-dot-product']]) {
    const { app, panel, send, thread } = await open({ replies: ['What does `encode` add?'] }, { bundle: PACK, view });
    assert.match(panel.querySelector('[data-chat-about]').innerHTML, new RegExp(`^Starts with: <a href="${about}">`));
    await send('Quiz me');
    assert.equal(app.tutor().pending.node, node);
    const meta = thread.children.at(-1).querySelector('[data-meta]').innerHTML;
    if (node === second) assert.match(meta, /^On <a href="t\.html#positional-encoding">[^<]*<\/a> · Code: <a href="#s02-a">encode<\/a>$/);
    else assert.doesNotMatch(meta, /Code/);
  }
});

test('a paired question links both sections, in the header, under the message and in why it was asked', async () => {
  const nodes = doc();
  Object.assign(nodes.nodes.find(n => n.id === 'positional-encoding'), { priority: 1 });
  const { app, panel, send, thread } = await open({ replies: ['Next?'], verdicts: [{ result: 'correct', answer: 'M' }] }, { nodes });
  const [a, b] = ['scaled-dot-product', 'positional-encoding'].map(id => `${doc().meta.slug}#${id}`);
  app.saveTutor(createTutor({ skills: { [a]: { level: 4, covered: true }, [b]: { level: 4, covered: true } }, pending: { node: b, kind: 'review' }, mixed: [{ node: a, partner: b }] }));
  await send('My answer');
  const both = /<a href="#scaled-dot-product">[^<]*<\/a> and <a href="#positional-encoding">[^<]*<\/a>$/;
  assert.match(panel.querySelector('[data-chat-about]').innerHTML, both);
  assert.match(thread.children.at(-1).querySelector('[data-meta]').innerHTML, both);
  const { node, partner } = app.docs.get('chat').thread.at(-1);
  assert.deepEqual([node, partner], [a, b], 'kept, so a reload shows both again');
  await send('Why this question?');
  assert.match(thread.children.at(-1).querySelector('[data-body]').innerHTML, /connects it with/);
});

test('while a finished reply is still being typed out, Clear drops it and Stop keeps it', async () => {
  for (const [button, kept] of [['clear', 0], ['stop', 2]]) {
    const { app, panel, input, send } = await open({ replies: ['Why divide by the square root?'] });
    globalThis.matchMedia = () => ({ matches: false });
    globalThis.requestAnimationFrame = () => 1; // the reveal has started and shows no more by itself
    const sending = send('Quiz me');
    await new Promise(r => setTimeout(r, 0));
    if (button === 'clear') {
      await panel.querySelector('[data-chat-clear]').fire('click');
      await panel.querySelector('[data-clear-yes]').fire('click');
    }
    else await panel.querySelector('[data-form]').fire('submit');
    await sending;
    assert.equal(app.docs.get('chat').thread.length, kept, button);
    assert.equal(Boolean(app.tutor().pending), kept > 0, button);
    assert.equal(input.value, '', 'the message was answered, so it does not come back to be sent again');
  }
});

test('with no question open a message is a question, and is not graded', async () => {
  const { app, claude, send } = await open({ replies: ['An answer.'] });
  await send('What is a softmax?');
  assert.equal(claude.calls.length, 1);
  assert.equal(app.tutor().pending, null);
});

test('a pack with nothing to level has the chat but no tutor', async () => {
  const nodes = doc();
  for (const n of nodes.nodes) if (n.kind === 'main') n.priority = 2;
  const { app, claude, panel, send, thread } = await open({ replies: ['An answer.'] }, { nodes });
  assert.doesNotMatch(panel.innerHTML, /Quiz me/);
  await send('Quiz me');
  assert.equal(claude.calls.length, 1);
  assert.match(thread.children.at(-1).querySelector('[data-body]').innerHTML, /An answer\./);
  assert.equal(app.tutor().pending, null);
});

test('Clear says what it deletes and deletes it only once confirmed; levels and ticks stay', async () => {
  const { app, panel, send, thread } = await open({});
  const ref = `${doc().meta.slug}#scaled-dot-product`;
  app.saveTutor(createTutor({ skills: { [ref]: { level: 3 } } }));
  const [clear, confirm, yes, no] = ['[data-chat-clear]', '[data-clear-confirm]', '[data-clear-yes]', '[data-clear-no]'].map(s => panel.querySelector(s));
  const says = () => panel.querySelector('[data-clear-what]').textContent;
  await clear.fire('click');
  assert.equal(says(), 'Delete this conversation?');
  await no.fire('click');
  await send('Quiz me');
  await clear.fire('click');
  assert.deepEqual([clear.hidden, confirm.hidden, says()], [true, false, 'Delete this conversation and the open question?']);
  assert.equal(thread.childElementCount, 2);
  await no.fire('click');
  assert.deepEqual([clear.hidden, confirm.hidden, thread.childElementCount, Boolean(app.tutor().pending)], [false, true, 2, true]);
  await clear.fire('click');
  await yes.fire('click');
  assert.deepEqual([clear.hidden, confirm.hidden, thread.innerHTML, app.tutor().pending], [false, true, '', null]);
  assert.equal(app.docs.get('chat').thread.length, 0);
  assert.equal(levelOf(app.tutor(), ref), 3);
});

// A page whose sources cover dropout, which no section does.
async function openWithDropout(fake, options) {
  const page = await open({ ...fake, verdicts: [{ section: null, title: 'Dropout', points: ['what is dropped', 'why weights are scaled'] }, ...(fake.verdicts ?? [])] }, options);
  window.SOURCES = [{ label: 'Paper', text: 'Dropout drops units and scales weights.' }];
  return page;
}

test('an offer survives a reload, and yes makes the skill, asks on it and finds it by name after', async () => {
  const first = await openWithDropout({});
  await first.send('Ask me about dropout');
  assert.deepEqual([first.app.tutor().own, first.app.tutor().pending], [{}, null]);
  assert.match(first.thread.children.at(-1).querySelector('[data-body]').innerHTML, /Dropout[\s\S]*what is dropped/);
  assert.equal(first.panel.querySelector('[data-offer]').hidden, false);
  const { app, claude, panel, send, thread } = await open({ replies: ['What does `x` drop?', 'And again?'] }, { stored: first.stored });
  assert.equal(panel.querySelector('[data-offer]').hidden, false);
  await send('Yes');
  assert.equal(app.tutor().own['own#dropout'].title, 'Dropout');
  assert.equal(app.tutor().pending.node, 'own#dropout');
  assert.equal(panel.querySelector('[data-offer]').hidden, true);
  assert.equal(panel.querySelector('[data-chat-about]').innerHTML, 'Asking about: Dropout');
  assert.equal(thread.children.at(-1).querySelector('[data-meta]').innerHTML, 'On Dropout');
  await send('Ask me about dropout');
  assert.equal(claude.calls.filter(c => c.json).length, 0, 'its title matches, so nothing is looked up');
  assert.deepEqual(app.rows('own').map(r => r.title), ['Dropout']);
  assert.equal(app.rows(doc().meta.slug).length, 1);
});

test('no to an offer saves no skill, and an offer lapses once the reader goes on to something else', async () => {
  for (const [reply, calls] of [['No', 1], ['What is a softmax?', 2]]) {
    const { app, claude, panel, send, thread } = await openWithDropout({ replies: ['An answer.'] });
    await send('Ask me about dropout');
    await send(reply);
    assert.deepEqual([app.tutor().own, panel.querySelector('[data-offer]').hidden, claude.calls.length], [{}, true, calls], reply);
    if (reply === 'No') assert.equal(thread.children.at(-1).className, 'turn q');
  }
});

test('a question left open when quizzing is turned off is dropped, and the level it had is kept', async () => {
  const stored = new Map();
  const ref = `${doc().meta.slug}#scaled-dot-product`;
  const full = await open({}, { stored });
  full.app.saveTutor(createTutor({ skills: { [ref]: { level: 3, covered: true } }, pending: { node: ref, kind: 'check' }, mixed: [{ node: ref }] }));
  const nodes = doc();
  nodes.meta.tutor = 'off';
  for (const n of nodes.nodes) delete n.quiz;
  const { app, claude, send, thread } = await open({ replies: ['An answer.'] }, { stored, nodes });
  assert.deepEqual([app.tutor().pending, app.tutor().mixed], [null, null]);
  await send('It scales the dot products.');
  assert.equal(claude.calls.length, 1, 'answered, not graded');
  assert.match(thread.children.at(-1).querySelector('[data-body]').innerHTML, /An answer\./);
  assert.equal(app.tutor().skills[ref].level, 3);
});
