import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPack, outline, packTools, sectionText, backgroundFor, whyAsked, findSection, material, codeNamed } from '../assets/lib/pack.js';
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
    code: [{ page: 'notes', title: 'My code', topic: 'attention', texts: { softmax: 'def softmax(x): ...', 'Masks, and why': 'A mask hides the future.' },
      about: { softmax: { view: 's02-attn', umbrella: A }, 'Masks, and why': { view: 's03-masks', umbrella: null } } }],
    sources: [{ label: 'Paper', url: 'https://x.org', text: 'The softmax saturates when the logits grow large.' }],
  });
}
const tool = (p, name) => packTools(p, { levels: (ref) => ref === A ? 3 : 0, ticks: new Set([A]) }).find(t => t.name === name);

test('the outline lists the umbrellas with their parts, and the ones the diagnostic already placed', () => {
  const d = doc();
  d.concepts.attention = { introducedBy: 'scaled-dot-product' };
  d.diagnostic = { results: [{ concept: 'attention', known: true }] };
  const o = outline('attention', d);
  assert.deepEqual(o.sections.map(s => [s.ref, s.parts]), [[A, [{ ref: 'attention#multi-head', title: 'Multi-head attention' }]]]);
  assert.deepEqual(o.known, [A]);
});

test('list_pack names every section and function, with levels only on umbrellas', () => {
  const list = tool(pack(), 'list_pack').execute();
  assert.match(list, /TOPIC attention: Attention Is All You Need/);
  assert.match(list, /attention#scaled-dot-product \| P0 \| idea \| .* \| 3\/5 \| ticked/);
  assert.match(list, /attention#prereq-dot-product \| background \| idea \| [^|]*$/m);
  assert.match(list, /attention#multi-head \| P0 \| idea \| [^|]*$/m);
  assert.match(list, /TOPIC other: Other topic/);
  assert.match(list, /NOTES notes: My code \(topic attention\)\nsoftmax\nMasks, and why$/);
});

test('read_section and read_code return one thing whole, and name the way out when it is missing', () => {
  const p = pack();
  assert.match(tool(p, 'read_section').execute({ ref: A }), /Every token asks/);
  assert.equal(tool(p, 'read_code').execute({ page: 'notes', function: 'softmax' }), 'def softmax(x): ...');
  assert.equal(tool(p, 'read_code').execute({ page: 'notes', function: 'Masks, and why' }), 'A mask hides the future.');
  assert.throws(() => tool(p, 'read_section').execute({ ref: 'x#y' }), /list_pack/);
  assert.throws(() => tool(p, 'read_code').execute({ page: 'notes', function: 'nope' }), /list_pack/);
});

test('a section reads with its model answer and the examples and problems under it', () => {
  const p = pack((t) => Object.assign(t.nodes.find(n => n.id === 'multi-head'), { role: 'problem', solution: 'Split into eight.' }));
  const text = sectionText(p, A);
  assert.match(text, /The author's model answer to "/);
  assert.match(text, /PROBLEM: [\s\S]*Split into eight\./);
});

test('an umbrella reads with its parts and their model answers, P2 ones only when asked about', () => {
  const p = pack((t) => t.nodes.push({ ...t.nodes[3], id: 'aside', title: 'An aside', parent: 'scaled-dot-product', order: 9 }));
  const text = sectionText(p, A);
  assert.match(text, /IDEA: [\s\S]*SECTION: Multi-head[\s\S]*The author's model answer to "/);
  assert.doesNotMatch(text, /An aside/);
  assert.match(sectionText(p, 'attention#aside'), /SECTION: An aside/);
});

test('long material is cut in the parts, never in the umbrella\'s own text', () => {
  const p = pack((t) => {
    t.nodes[1].spiral.intuition = 'own '.repeat(3000);
    for (const i of [1, 2]) t.nodes.push({ ...t.nodes[2], id: `long${i}`, title: `Long ${i}`, order: 10 + i, spiral: { intuition: 'part '.repeat(9000) } });
  });
  const text = sectionText(p, A);
  assert.equal(text.match(/own /g).length, 3000);
  assert.match(text, /SECTION: Long 1[\s\S]*SECTION: Long 2/);
  assert.ok(text.length < 26000, `${text.length}`);
});

test('a question\'s material lists the code credited to its umbrella, one line each, and the code a message names has a link', () => {
  const about = (view, umbrella) => ({ view, umbrella });
  const p = createPack({
    topics: [{ id: 'attention', ...doc() }],
    code: [{ page: 'notes', title: 'My code', topic: 'attention', texts: {
      softmax: '/* ---- softmax  (attn.c:12)\n * IDEA Scores to weights. */\nint softmax(void) {}',
      'The switch': '/*\n * PART 3\n */\n/* ====== run.S:86  enter_run: in and out ====== */\nENTRY(enter_run)\n/* ====== run.S:90  Traps, and more ====== */',
      'The guide': '# Guide', elsewhere: '# ---- elsewhere  (b.py:3)\n',
    }, about: { softmax: about('s02-attn', A), 'The switch': about('s03-switch', A), 'The guide': about('s01-guide', A), elsewhere: about('s04-b', null) } }],
  });
  const lines = ['notes | softmax | attn.c:12', 'notes | The switch | enter_run run.S:86; Traps, and more run.S:90', 'notes | The guide'].join('\n');
  assert.equal(material(p, { node: A }).code, lines);
  assert.equal(material(p, { node: 'attention#multi-head' }).code, lines, 'a part has its umbrella\'s');
  assert.equal(material(p, { node: 'attention#prereq-dot-product' }).code, '');
  assert.deepEqual(codeNamed(p, [A], 'Why does `enter_run(vcpu)` call `softmax`, and not `elsewhere` or softmaxes?'),
    [{ ref: 'notes#s02-attn', title: 'softmax' }, { ref: 'notes#s03-switch', title: 'enter_run' }]);
  assert.deepEqual(codeNamed(p, [A], 'Why is softmax slow?'), [], 'a plain word is not a function named');
});

test('a missed section points at the background it assumes, in this topic or another', () => {
  const p = pack((t) => {
    t.concepts = { ...t.concepts, dots: { introducedBy: 'prereq-dot-product' }, far: { introducedBy: 'other.html#prereq-dot-product' }, near: { introducedBy: 'multi-head' } };
    t.nodes.find(n => n.id === 'scaled-dot-product').assumes = ['dots', 'far', 'near'];
  });
  assert.deepEqual(backgroundFor(p, A).map(s => s.ref), ['attention#prereq-dot-product', 'other#prereq-dot-product']);
});

test('"why this question" names the section and the claim that rests on it', () => {
  assert.match(whyAsked(pack(), { node: A }), /"Scaled dot-product attention" \(P0\)\. This claim rests on it: "The paper claims/);
  assert.match(whyAsked(pack(), { node: 'attention#positional-encoding' }), /It is there because: /);
  assert.match(whyAsked(pack(), { node: A, partner: 'other#multi-head' }), /"Scaled dot-product attention" \(P0\) and connects it with "Multi-head attention" \(P0\)\. This claim rests on it: /);
});

test('"ask me about" finds a section by its words, or none', () => {
  assert.equal(findSection(pack(), parseCommand('Ask me about multi-head attention').about).ref, 'attention#multi-head');
  assert.equal(findSection(pack(), 'garbage collection'), null);
  assert.equal(findSection(pack(), 'the multi-head attention code in the original paper, with examples').ref, 'attention#multi-head',
    'a title named in full is found among other words');
  const two = createPack({ topics: [{ id: 't', meta: { title: 'T' }, nodes: [
    { id: 'a', kind: 'main', priority: 0, title: 'Four worlds and the granule table' },
    { id: 'b', kind: 'main', priority: 0, title: 'Granule states' }] }], code: [], sources: [] });
  assert.equal(findSection(two, 'granule').ref, 't#b', 'of equal matches the shortest title wins');
});

test('a light topic levels its P0 umbrellas only, and a topic with the tutor off levels none', () => {
  const d = JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
  d.nodes.find(n => n.id === 'positional-encoding').priority = 1;
  const all = outline('attention', d).sections;
  assert.deepEqual(all.map(s => s.priority), [0, 1]);
  d.meta.tutor = 'light';
  assert.deepEqual(outline('attention', d).sections.map(s => s.ref), all.filter(s => s.priority === 0).map(s => s.ref));
  d.meta.tutor = 'off';
  assert.deepEqual(outline('attention', d).sections, []);
  assert.deepEqual(outline('attention', d).known, []);
});
