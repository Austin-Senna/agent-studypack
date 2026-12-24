import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { escapeHtml, renderProse } from '../assets/lib/prose.js';
import { renderSidebar, renderNode, renderSection, renderRefs, renderMasthead, renderDiagram, stepIndex } from '../assets/lib/render.js';
import { renderPanel, renderProgress } from '../assets/lib/panel.js';
import { renderLevel, renderLevelStrip, renderTopicLevels, renderTopicRows, renderMeter, renderLevelChange } from '../assets/lib/levels.js';
import { buildRefs } from '../assets/lib/refs.js';
import { buildTree } from '../assets/lib/tree.js';
import { createTutor } from '../assets/lib/tutor.js';

const doc = () => JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
const nodeById = (id) => doc().nodes.find(n => n.id === id);
const A = 'scaled-dot-product';
const B = 'multi-head';
const row = (level, more = {}) => ({ ref: `t#${A}`, title: 'Attention', level, half: false, name: 'x', text: 'Level up needs', ...more });

test('html special characters are escaped', () => {
  assert.equal(escapeHtml('<script>&"'), '&lt;script&gt;&amp;&quot;');
});

test('prose escapes before applying markdown', () => {
  const out = renderProse('a <b> tag and **bold**');
  assert.match(out, /&lt;b&gt;/);
  assert.match(out, /<strong>bold<\/strong>/);
});

test('prose splits paragraphs on blank lines', () => {
  const out = renderProse('one\n\ntwo');
  assert.equal((out.match(/<p>/g) ?? []).length, 2);
});

test('prose renders code spans and lists', () => {
  assert.match(renderProse('use `d_k` here'), /<code>d_k<\/code>/);
  const list = renderProse('- alpha\n- beta');
  assert.match(list, /<ul>/);
  assert.equal((list.match(/<li>/g) ?? []).length, 2);
});

test('the sidebar nests children under their parent', () => {
  const html = renderSidebar(doc().nodes, { currentId: 'scaled-dot-product' });
  const parentIdx = html.indexOf('data-row="scaled-dot-product"');
  const childIdx  = html.indexOf('data-row="multi-head"');
  const nextRoot  = html.indexOf('data-row="positional-encoding"');
  assert.ok(parentIdx < childIdx && childIdx < nextRoot, 'child must sit between its parent and the next root');
});

test('a node renders all three layers in reading order', () => {
  const html = renderNode(nodeById('scaled-dot-product'));
  const i = html.indexOf('Every token asks');
  const c = html.indexOf('With three tokens');
  const f = html.indexOf('Attention of Q');
  assert.ok(i >= 0 && i < c && c < f, 'intuition, then concrete, then formal');
});

test('a node renders its wrong turn', () => {
  const html = renderNode(nodeById('scaled-dot-product'));
  assert.match(html, /numerical overflow/);
  assert.match(html, /variance proportional/);
});

test('the masthead front-loads the claim summary', () => {
  const html = renderMasthead(doc().meta);
  assert.match(html, /sequence transduction needs no recurrence/);
});

test('the masthead states the claim and does not narrate how learning will feel', () => {
  const html = renderMasthead(doc().meta);
  assert.ok(html.includes(doc().meta.claimSummary));
  assert.doesNotMatch(html, /data-honesty|will feel/i);
});

test('the formal layer renders collapsed under Details', () => {
  const n = doc().nodes.find(x => x.spiral?.formal);
  const html = renderNode(n);
  assert.match(html, /<details class="layer layer-formal">\s*<summary>Details<\/summary>/);
  assert.doesNotMatch(html, /<details[^>]*open/);
});

test('a stepped diagram shows step one, defers the rest, and clamps at both ends', () => {
  const html = renderDiagram({ alt: 'build-up', steps: [
    { mermaid: 'flowchart LR\n A-->B', alt: 'a', caption: 'One part' },
    { mermaid: 'flowchart LR\n A-->B-->C', alt: 'b', caption: 'Add **C**' },
  ] });
  assert.match(html, /data-steps="2"/);
  assert.match(html, /data-step="0">[\s\S]*data-mermaid /);
  assert.match(html, /data-step="1" hidden>[\s\S]*data-mermaid-deferred/);
  assert.match(html, /Step 1 of 2/);
  assert.match(html, /<strong>C<\/strong>/);
  assert.equal(stepIndex(0, -1, 2), 0);
  assert.equal(stepIndex(0, 1, 2), 1);
  assert.equal(stepIndex(1, 1, 2), 1);
});

test('a single diagram renders as before', () => {
  const html = renderDiagram({ mermaid: 'flowchart LR\n A-->B', alt: 'x' });
  assert.match(html, /data-mermaid /);
  assert.doesNotMatch(html, /step-controls/);
});

test('the masthead lists the sources it was built from', () => {
  const html = renderMasthead(doc().meta);
  assert.match(html, /Vaswani et al\. 2017/);
  assert.match(html, /href="https:\/\/arxiv\.org\/abs\/1706\.03762"/);
});

test('a list directly under a sentence renders as a list, not literal dashes', () => {
  const html = renderProse('Two things:\n- alpha\n- beta');
  assert.match(html, /<p>Two things:<\/p><ul><li>alpha<\/li><li>beta<\/li><\/ul>/);
});

test('numbered lists, headings and fenced code render', () => {
  assert.match(renderProse('1. first\n2. second'), /<ol><li>first<\/li><li>second<\/li><\/ol>/);
  assert.match(renderProse('### Why'), /<h4>Why<\/h4>/);
  const code = renderProse('```\nx = <1>\n\ny\n```');
  assert.match(code, /<pre><code>x = &lt;1&gt;\n\ny<\/code><\/pre>/);
});

test('bold at the start of a line is not mistaken for a bullet', () => {
  assert.match(renderProse('**Static features** cost little'), /^<p><strong>Static features<\/strong>/);
});

test('a paper figure renders with alt text, caption and a linked credit', () => {
  const n = nodeById('scaled-dot-product');
  n.figures = [{ src: 'data:image/png;base64,AA', alt: 'The attention block', caption: 'Figure 2 of the paper.',
                 credit: 'Vaswani et al. 2017', url: 'https://arxiv.org/abs/1706.03762' }];
  const html = renderNode(n);
  assert.match(html, /<img src="data:image\/png;base64,AA" alt="The attention block"/);
  assert.match(html, /Figure 2 of the paper\./);
  assert.match(html, /<a href="https:\/\/arxiv\.org\/abs\/1706\.03762">Vaswani et al\. 2017<\/a>/);
});

test('a mermaid diagram ships as escaped source for the page to draw, with its alt text', () => {
  const n = nodeById('scaled-dot-product');
  n.diagram = { mermaid: 'flowchart LR\n  Q --> S["scores <x>"]', alt: 'Q feeds the scores' };
  const html = renderNode(n);
  assert.match(html, /<pre class="mermaid" data-mermaid data-alt="Q feeds the scores">flowchart LR\n  Q --&gt; S\[&quot;scores &lt;x&gt;&quot;\]<\/pre>/);
});

test('indented bullets nest inside the item above them', () => {
  const html = renderProse('- parent\n  - child one\n  - child two\n- sibling');
  assert.equal(html, '<ul><li>parent<ul><li>child one</li><li>child two</li></ul></li><li>sibling</li></ul>');
});

test('a numbered list can hold nested bullets', () => {
  const html = renderProse('1. first\n   - detail\n2. second');
  assert.equal(html, '<ol><li>first<ul><li>detail</li></ul></li><li>second</li></ol>');
});

test('pipe tables render with a header row, and a stray pipe in prose does not', () => {
  const html = renderProse('| Rung | GSM8K |\n|---|---|\n| constant | **0.209** |');
  assert.match(html, /<div class="scroll-x"><table><thead><tr><th>Rung<\/th><th>GSM8K<\/th><\/tr><\/thead><tbody><tr><td>constant<\/td><td><strong>0\.209<\/strong><\/td><\/tr><\/tbody><\/table><\/div>/);
  assert.match(renderProse('a | b'), /^<p>a \| b<\/p>$/);
});

test('quotes render as blockquotes and stay escaped', () => {
  assert.equal(renderProse('> the paper says <this>'), '<blockquote><p>the paper says &lt;this&gt;</p></blockquote>');
});

test('a node without a formal layer renders no empty formal block', () => {
  const d = JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
  const n = d.nodes.find(x => x.kind === 'background');
  delete n.spiral.formal;
  assert.ok(!renderNode(n).includes('layer-formal'));
});

test('prose links to http(s) sources only', () => {
  const html = renderProse('[AIRS-Bench](https://arxiv.org/abs/2602.06855) found it. [x](javascript:alert(1))');
  assert.match(html, /<a href="https:\/\/arxiv.org\/abs\/2602.06855">AIRS-Bench<\/a> found it/);
  assert.doesNotMatch(html, /href="javascript/);
});

test('a local file citation shows its label, never the raw markdown or a dead link', () => {
  const html = renderProse('Cost is linear [L21 s.3](file:///Users/me/lect21.pdf#page=3) here.');
  assert.match(html, /Cost is linear L21 s\.3 here\./);
  assert.doesNotMatch(html, /file:|\]\(/);
});

test('caveats render collapsed under their own small heading, and nothing renders without them', () => {
  const n = { ...nodeById('scaled-dot-product'), caveats: 'The group sizes come from a **search snippet**.' };
  const html = renderNode(n);
  assert.match(html, /<details class="caveats">\s*<summary>What could not be checked<\/summary>[\s\S]*<strong>search snippet<\/strong>/);
  assert.doesNotMatch(html, /<details class="caveats" open/);
  assert.doesNotMatch(renderNode(nodeById('scaled-dot-product')), /caveats/);
});

test('a wrong turn renders links and emphasis like the body does', () => {
  const n = { ...nodeById('scaled-dot-product'), wrongTurn: { belief: 'If you think **X**', correction: '[Vafa et al.](https://arxiv.org/abs/2406.03689) show otherwise.' } };
  const html = renderNode(n);
  assert.match(html, /<p class="belief">If you think <strong>X<\/strong>/);
  assert.match(html, /<p class="correction"><a href="https:\/\/arxiv.org\/abs\/2406.03689">Vafa et al.<\/a> show otherwise/);
});

test('a study-pack bundle sibling page is a link', () => {
  assert.match(renderProse('See [L05 s.18](sources.html#L05-18).'), /<a href="sources\.html#L05-18">L05 s\.18<\/a>/);
  assert.match(renderRefs([{ n: 1, label: 'SQL', url: 'sql.html' }]), /<a href="sql\.html">/);
  for (const url of ['file:///x/l05.pdf', '../up.html', 'ftp://x']) assert.doesNotMatch(renderRefs([{ n: 1, label: 'L', url }]), /<a /, url);
});

test('the sidebar marks the current section and folds supplemental ones, under plain headings', () => {
  const html = renderSidebar(doc().nodes, { currentId: B });
  assert.match(html, /href="#multi-head" class="tree-item is-current" aria-current="true"/);
  const at = (text) => html.indexOf(text);
  assert.ok(at('>Background<') < at('#prereq-dot-product') && at('#prereq-dot-product') < at('>Main<'));
  assert.ok(at(`#${B}`) < at('Supplemental (1)') && at('Supplemental (1)') < at('#positional-encoding'));
  assert.doesNotMatch(html, /tree-extra" open/);
  assert.match(renderSidebar(doc().nodes, { currentId: 'positional-encoding' }), /tree-extra" open/, 'open when the reader is in it');
});

test('every sidebar section has a tick the reader sets, and progress counts ticks, not levels', () => {
  const { nodes } = doc();
  const rows = new Map([[A, row(4)], [B, row(0)]]);
  const html = renderSidebar(nodes, { currentId: A, rows, ticked: new Set([A]) });
  assert.equal(html.match(/data-mark="/g).length, nodes.length);
  assert.match(html, new RegExp(`data-mark="${A}" aria-pressed="true"`));
  assert.match(html, /Background<span>0\/1 read/);
  assert.match(html, /Main<span>1\/3 read/);
  assert.match(html, /1 of 2 confirmed[\s\S]*<b>50%<\/b>/);
});

test('the sidebar shows levels only when the tutor is in use, and only on the rows it is given', () => {
  assert.doesNotMatch(renderSidebar(doc().nodes, { currentId: A }), /class="lvl/);
  const html = renderSidebar(doc().nodes, { currentId: A, rows: new Map([[A, row(3)], [B, row(0)]]) });
  assert.match(html, /data-level="3"[^>]*aria-label="Level 3 of 5: can do with help"/);
  assert.equal(html.match(/data-level=/g).length, 2);
});

test('the sidebar says which main ideas are P0 and which P1, and marks no others', () => {
  const nodes = doc().nodes.map(n => n.id === B ? { ...n, priority: 1 } : n);
  const marked = [...renderSidebar(nodes, { currentId: A }).matchAll(/href="#([^"]+)"[^>]*><span class="label"><span class="tree-p"[^>]*>(P\d)/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(marked, [[A, 'P0'], [B, 'P1']]);
});

test('a level reads as n/5 with five pips, and half-earned progress fills half a pip', () => {
  const html = renderLevel({ level: 3, half: true });
  assert.match(html, /<b>3<\/b>\/5/);
  assert.equal(html.match(/class="on"/g).length, 3);
  assert.equal(html.match(/class="half"/g).length, 1);
  assert.match(html, /halfway to 4/);
  assert.doesNotMatch(html, /is-confirmed/);
  assert.match(renderLevel({ level: 4 }), /is-confirmed/);
});

test('the fourth pip is marked as the goal at every level, on a section and in a level-up card', () => {
  const goalAt = (html) => [...html.matchAll(/<i[^>]*>/g)].flatMap(([pip], i) => pip.includes('data-goal') ? [i + 1] : []);
  for (const level of [0, 3, 4, 5]) assert.deepEqual(goalAt(renderLevel({ level })), [4]);
  assert.deepEqual(goalAt(renderLevelChange({ from: 1, to: 2 }, 'A')), [4]);
});

test('a topic on the hub shows each section as n/5, linked and named, then its bar and percentage', () => {
  const html = renderTopicLevels([row(4), row(1, { title: 'B <i>' })], (ref) => `page.html#${ref}`);
  assert.match(html, new RegExp(`data-level="4"[^>]*href="page.html#t#${A}"[^>]*><b>4</b>/5</a>`));
  assert.match(html, /title="B &lt;i&gt;"[^>]*level 1 of 5"><b>1<\/b>\/5<\/a>/);
  assert.match(html, /1 of 2 confirmed[\s\S]*<b>63%<\/b>/);
});

test('an opened topic names each section, with its bar, the goal mark and its level', () => {
  const [first, second] = renderTopicRows([row(4), row(1, { title: 'B <i>', code: true })], (ref) => `page.html#${ref}`).split('</li>');
  assert.match(second, /^<li [^>]* data-code>/);
  assert.doesNotMatch(first, /data-code/);
  assert.match(first, new RegExp(`class="is-confirmed"[^>]*><a href="page.html#t#${A}">Attention</a>[\\s\\S]*--goal:80%[\\s\\S]*width:80%[\\s\\S]*<b>4</b>/5`));
  assert.match(second, /class=""[^>]*><a [^>]*>B &lt;i&gt;<\/a>[\s\S]*width:20%[\s\S]*<b>1<\/b>\/5/);
});

test('the bar over a set of sections is green for the confirmed ones and blue for the others\' progress', () => {
  const widths = (...levels) => [...renderMeter(levels.map(level => row(level))).matchAll(/<i( class="is-confirmed")? style="width:([\d.]+)%"/g)].map(m => [Boolean(m[1]), Number(m[2])]);
  assert.deepEqual(widths(4, 2, 0, 0), [[true, 25], [false, 12.5]]);
  assert.deepEqual(widths(4, 3, 0, 0), [[true, 25], [false, 18.75]], 'a level-up short of the target moves it');
  assert.deepEqual(widths(5, 4), [[true, 100], [false, 0]]);
  assert.deepEqual(widths(), [[true, 0], [false, 0]]);
});

test('a level change is a card: up says what was reached, down says it comes back', () => {
  assert.match(renderLevelChange({ from: 2, to: 3 }, 'A <i>'), /Level up[\s\S]*A &lt;i&gt;[\s\S]*<s>2<\/s> <b>3<\/b>\/5[\s\S]*Can do with help/);
  assert.match(renderLevelChange({ from: 3, to: 4 }, 'A'), /is-confirmed[\s\S]*Confirmed/);
  const down = renderLevelChange({ from: 3, to: 2 }, 'A');
  assert.match(down, /Level down[\s\S]*comes back soon/);
  assert.doesNotMatch(down, /is-up/);
});

test('an umbrella shows its level and what raises it; others show none', () => {
  assert.match(renderNode(nodeById(A), { row: row(2) }), /lvl-strip[\s\S]*Level up needs/);
  assert.doesNotMatch(renderNode(nodeById('prereq-dot-product')), /lvl-strip/);
  assert.match(renderLevelStrip(row(2), { quiz: true }), /data-quiz-me="t#scaled-dot-product"/);
  assert.doesNotMatch(renderLevelStrip(row(2)), /data-quiz-me/, 'no button when the chat cannot ask');
});

test('a part offers "Quiz me on this" without a level, once the chat can ask', () => {
  const { nodes } = doc();
  const [tree] = buildTree(nodes).filter(t => t.node.id === A);
  const render = (quizRef) => renderSection(tree, { refs: buildRefs(nodes), rows: new Map([[A, row(1)]]), quizRef });
  const html = render((id) => `t#${id}`);
  assert.deepEqual([...html.matchAll(/data-quiz-me="([^"]+)"/g)].map(m => m[1]), [`t#${A}`, `t#${B}`]);
  assert.equal(html.match(/class="lvl-strip/g).length, 1);
  assert.doesNotMatch(render(null), /data-quiz-me/);
});

test('a section is labeled with its priority and role, and a problem hides its solution', () => {
  assert.match(renderNode(nodeById(A)), /<b>P0<\/b> main line/);
  const problem = { ...nodeById('positional-encoding'), role: 'problem', solution: 'Shift **both**.' };
  const html = renderNode(problem);
  assert.match(html, /<b>P2<\/b> supplemental[\s\S]*role-problem/);
  assert.match(html, /<details class="layer solution">\s*<summary>Show solution<\/summary>[\s\S]*<strong>both<\/strong>/);
  assert.match(renderNode(nodeById('prereq-dot-product')), /class="kicker">Background/);
});

test('a section page shows its children in place, with supplemental ones folded', () => {
  const { nodes } = doc();
  nodes.push({ ...nodeById('positional-encoding'), id: 'extra', parent: A, order: 9 });
  const tree = buildTree(nodes).find(t => t.node.id === A);
  const html = renderSection(tree, { refs: buildRefs(nodes) });
  assert.match(html, /<div class="child" id="multi-head">/);
  assert.match(html, /<details class="extra" id="extra">/);
});

test('references are numbered across the page in reading order, and the same source keeps its number', () => {
  const { nodes } = doc();
  nodes[2].sources = [structuredClone(nodes[1].sources[0]), { label: 'Other', url: 'https://x.org', passage: 'the <words>' }];
  const { list, byNode } = buildRefs(nodes);
  assert.deepEqual(list.map(r => r.n), list.map((_, i) => i + 1));
  assert.equal(byNode.get(nodes[2].id)[0].n, byNode.get(nodes[1].id)[0].n);
  const mine = byNode.get(nodes[2].id);
  const html = renderNode({ ...nodes[2], spiral: { intuition: 'Shown by [Other](https://x.org).' } }, { refs: mine });
  assert.doesNotMatch(html, /the &lt;words&gt;/, 'the page quotes nothing');
  assert.match(html, new RegExp(`class="ref" data-ref="${mine[1].n}"`));
  assert.match(renderRefs(mine), /<blockquote>the &lt;words&gt;<\/blockquote>[\s\S]*href="https:\/\/x\.org">Open the source/);
});

test('the chat panel is one conversation with a steering menu and a model picker', () => {
  const html = renderPanel({ tier: 'complex' });
  for (const a of ['skip', 'why', 'example', 'tell', 'easier', 'harder', 'start']) assert.ok(html.includes(`data-act="${a}"`), a);
  for (const x of ['data-steer', 'data-ask-about', 'data-chat-close', 'data-chat-clear', '<textarea data-input']) assert.ok(html.includes(x), x);
  assert.match(html, /<option value="complex" selected>Deep<\/option>/);
  assert.match(html, /class="chat-resize" data-chat-resize role="separator" aria-orientation="vertical"[^>]*tabindex="0"/);
  const plain = renderPanel({ tutor: false });
  assert.ok(!plain.includes('data-steer') && !plain.includes('data-act='));
});

test('what the panel shows from the reader or the model is escaped', () => {
  const tutor = createTutor({ skills: { 't#a': { level: 4 } }, misconceptions: [{ node: 't#a', text: '<b>' }] });
  const topics = [{ id: 't', title: 'T <i>', sections: [{ ref: 't#a', title: 'A <i>', parts: [] }] }];
  const map = renderProgress(topics, tutor, (ref) => `#${ref}`);
  assert.match(map, /T &lt;i&gt;[\s\S]*A &lt;i&gt;[\s\S]*&lt;b&gt;/);
});

test('a skill of the reader\'s own has its level but no page to link to: a button in Progress, plain on the hub', () => {
  const tutor = createTutor({ own: { 'own#x': { title: 'X <i>', points: [] } }, skills: { 'own#x': { level: 2 } } });
  const href = (ref) => ref.startsWith('own#') ? null : `#${ref}`;
  assert.match(renderProgress([], tutor, href), /<h4>Your own<\/h4>[\s\S]*<button[^>]* data-quiz-me="own#x">X &lt;i&gt;<\/button>[\s\S]*data-level="2"/);
  assert.doesNotMatch(renderProgress([], createTutor(), href), /Your own/);
  const rows = [row(2, { ref: 'own#x', title: 'X <i>' })];
  for (const html of [renderTopicLevels(rows, href), renderTopicRows(rows, href)]) {
    assert.match(html, /X &lt;i&gt;/);
    assert.doesNotMatch(html, /<a|href/);
  }
});
