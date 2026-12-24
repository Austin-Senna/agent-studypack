import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../assets/app.js';
import { startPage } from '../assets/explainer.js';
import { stamp } from '../assets/lib/storage.js';
import { fakeClaude } from './fake-claude.mjs';
import { element } from './fake-dom.mjs';

const settled = () => new Promise(r => setTimeout(r, 0));

const doc = () => JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));

// An element that also reads the <details> and <div>s out of the markup it is given, nested as written.
function parsing() {
  let html = '';
  let parts = [];
  const node = (tag, attrs, parentElement) => ({
    tag, id: attrs.match(/ id="([^"]+)"/)?.[1], open: false, parentElement, scrollIntoView() {},
    closest(sel) { return this.tag === sel ? this : parentElement?.closest(sel) ?? null; },
  });
  return Object.defineProperty(Object.assign(element(), { find: (id) => parts.find(p => p.id === id), querySelectorAll: (sel) => parts.filter(p => p.tag === sel) }), 'innerHTML', {
    get: () => html,
    set(markup) {
      html = markup;
      parts = [];
      let at = node('main', '');
      for (const [, end, tag, attrs] of markup.matchAll(/<(\/?)(details|div)\b([^>]*)>/g)) {
        if (end) at = at.parentElement; else parts.push(at = node(tag, attrs, at));
      }
    },
  });
}

// The topic page on the fixture, opened at `hash`, with the reader's db connected.
async function open(hash, nodes = doc()) {
  const claude = fakeClaude();
  const byId = new Map([['content', parsing()]]);
  const content = byId.get('content');
  const get = (id) => { if (content.find(id)) return content.find(id); if (!byId.has(id)) byId.set(id, element()); return byId.get(id); };
  Object.assign(globalThis, {
    window: { NODES: nodes, claude }, location: { hash }, addEventListener() {}, dispatchEvent() {}, scrollTo() {}, matchMedia: () => ({ matches: false }), CSS: { escape: (s) => s },
    document: Object.assign(element(), { documentElement: element(), body: element(), getElementById: get }),
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem() {} } });
  const app = createApp();
  startPage(app);
  await settled();
  const save = async (doc) => { (await claude.use('db')).collection().doc(`topic-${app.topicId}`).set(doc); await settled(); };
  return { app, save, content, theme: get('theme-toggle') };
}

test('an answer given on another device shows in the open quick check, and nothing else repaints it', async () => {
  const { app, save, content } = await open('#quick-check');
  assert.match(content.innerHTML, /data-state="open"/);
  await save(stamp({}, { checks: { 'scaled-dot-product': -1 } }, 1));
  assert.match(content.innerHTML, /data-check="scaled-dot-product" data-state="missed"/);
  content.innerHTML = 'as it was';
  app.docs.set('chat', { notes: 'n' });
  assert.equal(content.innerHTML, 'as it was', 'so the option in focus keeps it');
});

test('a link into folded sections opens each of them, and a repaint keeps what is open and what is shut', async () => {
  const nodes = doc();
  Object.assign(nodes.nodes.find(n => n.id === 'multi-head'), { priority: 2 });
  Object.assign(nodes.nodes.find(n => n.id === 'positional-encoding'), { parent: 'multi-head', priority: 2 });
  const { app, content, theme } = await open('#positional-encoding', nodes);
  const opened = () => content.querySelectorAll('details').flatMap((d, i) => d.open ? [d.id ?? i] : []);
  assert.deepEqual(opened(), ['multi-head', 'positional-encoding']);
  app.onQuizReady();
  assert.deepEqual(opened(), ['multi-head', 'positional-encoding'], 'when the chat is ready');
  content.find('positional-encoding').open = false;
  content.querySelectorAll('details')[0].open = true;
  await theme.fire('click');
  assert.deepEqual(opened(), [0, 'multi-head'], 'when the theme changes');
});
