import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../assets/app.js';
import { startPage } from '../assets/explainer.js';
import { stamp } from '../assets/lib/storage.js';
import { fakeClaude } from './fake-claude.mjs';
import { element } from './fake-dom.mjs';

const settled = () => new Promise(r => setTimeout(r, 0));

// The topic page on the fixture, opened at `hash`, with the reader's db connected.
async function open(hash) {
  const nodes = JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
  const claude = fakeClaude();
  const byId = new Map();
  const get = (id) => { if (!byId.has(id)) byId.set(id, element()); return byId.get(id); };
  Object.assign(globalThis, {
    window: { NODES: nodes, claude }, location: { hash }, addEventListener() {}, dispatchEvent() {}, scrollTo() {}, matchMedia: () => ({ matches: false }), CSS: { escape: (s) => s },
    document: Object.assign(element(), { documentElement: element(), body: element(), getElementById: get }),
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem() {} } });
  const app = createApp();
  startPage(app);
  await settled();
  const save = async (doc) => { (await claude.use('db')).collection().doc(`topic-${app.topicId}`).set(doc); await settled(); };
  return { app, save, content: get('content') };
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
