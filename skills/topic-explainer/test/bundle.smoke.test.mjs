import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { bundle } from '../assets/build.mjs';
import { outline } from '../assets/lib/pack.js';

// A deliberately forgiving DOM: every lookup succeeds and every element answers
// anything. The point is not fidelity — it is that the bundle must EVALUATE without
// throwing. A load-time throw aborts start() and silently kills event wiring.
function fakeDom(nodes) {
  const el = () => {
    const e = {
      textContent: '', innerHTML: '', href: '', hidden: false, disabled: false, value: '',
      className: '', dataset: {}, style: { setProperty() {}, removeProperty() {} },
      setAttribute() {}, getAttribute: () => null, removeAttribute() {}, setPointerCapture() {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener() {}, removeEventListener() {}, append() {}, remove() {},
      closest: () => null, matches: () => false, getBoundingClientRect: () => ({ width: 0, height: 0 }),
      click() {},
    };
    e.querySelector = () => el();
    e.querySelectorAll = () => [];
    return e;
  };
  const doc = el();
  doc.documentElement = el();
  doc.documentElement.clientWidth = 1400;
  doc.getElementById = () => el();
  doc.createElement = () => el();
  doc.body = el();
  doc.head = el();
  return doc;
}

function runBundle(nodes, { tutor = 'on', hash = '', pack } = {}) {
  const src = bundle();
  const document = fakeDom(nodes);
  const errors = [];
  const win = {
    NODES: nodes, TUTOR: tutor, PACK: pack,
    addEventListener() {}, scrollTo() {}, innerWidth: 1400,
    matchMedia: () => ({ matches: false }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  const sandbox = {
    window: win, document, location: { hash, reload() {} },
    CSS: { escape: (s) => s }, console,
    localStorage: win.localStorage, matchMedia: win.matchMedia,
    setTimeout, clearTimeout, AbortController, CustomEvent, Event,
    addEventListener() {}, dispatchEvent() {}, scrollTo() {},
    Element: function () {}, DOMException: Error,
    MutationObserver: class { observe() {} },
  };
  // `globalThis.localStorage` is read by storage.js via a try/catch, so expose it too.
  const fn = new Function(...Object.keys(sandbox), `${src}`);
  fn(...Object.values(sandbox));
  return errors;
}

test('the bundled page script evaluates without throwing', () => {
  const doc = JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
  assert.doesNotThrow(
    () => runBundle(doc),
    'a load-time throw aborts start() and silently disables hashchange and keydown wiring',
  );
});

test('the bundle survives a document with no nodes', () => {
  assert.doesNotThrow(() => runBundle({ meta: { slug: 'x' }, nodes: [] }));
});

test('the bundle evaluates in every tutor variant with no sample capability', () => {
  const doc = JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
  for (const tutor of ['off', 'on']) assert.doesNotThrow(() => runBundle(doc, { tutor }), tutor);
});

test('the bundle evaluates on the quick check, on a pack page and on a pack page without a topic', () => {
  const doc = JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
  const pack = { key: 'k', title: 'P', page: 'attention', topics: [outline('attention', doc)] };
  assert.doesNotThrow(() => runBundle(doc, { hash: '#quick-check' }));
  assert.doesNotThrow(() => runBundle(doc, { pack }));
  assert.doesNotThrow(() => runBundle(undefined, { pack: { ...pack, page: 'index' } }));
});

test('the bundle has no renamed imports, which concatenation would silently drop', () => {
  const dir = new URL('../assets/', import.meta.url);
  const sources = readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.js')).map(f => readFileSync(new URL(f, dir), 'utf8'));
  for (const src of sources) assert.doesNotMatch(src, /^import \{[^}]*\bas\b[^}]*\}/m);
});
