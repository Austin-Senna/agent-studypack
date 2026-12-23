import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPack, outline, packTools, sectionText, backgroundFor, whyAsked, findSection } from '../assets/lib/pack.js';
import { upgrade } from '../assets/lib/schema.js';
import { parseCommand } from '../assets/lib/tutor.js';

const doc = () => JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
const A = 'attention#scaled-dot-product';

function pack(edit = () => {}) {
  const topic = { id: 'attention', ...doc() };
  edit(topic);
  const other = { id: 'other', ...upgrade(doc()), meta: { title: 'Other topic', claimSummary: 'One. Two.' } };
  return createPack({
    topics: [topic, other],
    code: [{ page: 'notes', title: 'My code', functions: { softmax: 'def softmax(x): ...' } }],
    sources: [{ label: 'Paper', url: 'https://x.org', text: 'The softmax saturates when the logits grow large.' }],
  });
}
const tool = (p, name) => packTools(p, { levels: (ref) => ref === A ? 3 : 0, ticks: new Set([A]) }).find(t => t.name === name);

test('the outline lists the tracked sections and the ones the diagnostic already placed', () => {
  const d = doc();
  d.concepts.attention = { introducedBy: 'scaled-dot-product' };
  d.diagnostic = { results: [{ concept: 'attention', known: true }] };
  const o = outline('attention', d);
  assert.deepEqual(o.sections.map(s => s.ref), [A, 'attention#multi-head']);
  assert.deepEqual(o.known, [A]);
});

test('list_pack names every section and function, with levels only on tracked ones', () => {
  const list = tool(pack(), 'list_pack').execute();
  assert.match(list, /TOPIC attention: Attention Is All You Need/);
  assert.match(list, /attention#scaled-dot-product \| P0 \| idea \| .* \| 3\/5 \| ticked/);
  assert.match(list, /attention#prereq-dot-product \| background \| idea \| [^|]*$/m);
  assert.match(list, /TOPIC other: Other topic/);
  assert.match(list, /CODE notes: My code\nsoftmax/);
});

test('read_section and read_code return one thing whole, and name the way out when it is missing', () => {
  const p = pack();
  assert.match(tool(p, 'read_section').execute({ ref: A }), /Every token asks/);
  assert.equal(tool(p, 'read_code').execute({ page: 'notes', function: 'softmax' }), 'def softmax(x): ...');
  assert.throws(() => tool(p, 'read_section').execute({ ref: 'x#y' }), /list_pack/);
  assert.throws(() => tool(p, 'read_code').execute({ page: 'notes', function: 'nope' }), /list_pack/);
});

test('a section reads with its model answer and the examples and problems under it', () => {
  const p = pack((t) => Object.assign(t.nodes.find(n => n.id === 'multi-head'), { role: 'problem', solution: 'Split into eight.' }));
  const text = sectionText(p, A);
  assert.match(text, /The author's model answer to "/);
  assert.match(text, /PROBLEM: [\s\S]*Split into eight\./);
});

test('a missed section points at the background it assumes, in this topic or another', () => {
  const p = pack((t) => {
    t.concepts = { ...t.concepts, dots: { introducedBy: 'prereq-dot-product' }, far: { introducedBy: 'other.html#prereq-dot-product' }, near: { introducedBy: 'multi-head' } };
    t.nodes.find(n => n.id === 'scaled-dot-product').assumes = ['dots', 'far', 'near'];
  });
  assert.deepEqual(backgroundFor(p, A).map(s => s.ref), ['attention#prereq-dot-product', 'other#prereq-dot-product']);
});

test('"why this question" names the section and the claim that rests on it', () => {
  assert.match(whyAsked(pack(), A), /"Scaled dot-product attention" \(P0\)\. This claim rests on it: "The paper claims/);
  assert.match(whyAsked(pack(), 'attention#positional-encoding'), /It is there because: /);
});

test('"ask me about" finds a section by its words, or none', () => {
  assert.equal(findSection(pack(), parseCommand('Ask me about multi-head attention').about).ref, 'attention#multi-head');
  assert.equal(findSection(pack(), 'garbage collection'), null);
});
