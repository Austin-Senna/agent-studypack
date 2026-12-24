import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verify, visibleWords } from '../assets/verify.mjs';

const doc = () => JSON.parse(readFileSync(new URL('./fixtures/attention.nodes.json', import.meta.url)));
const src = () => readFileSync(new URL('./fixtures/attention.source.txt', import.meta.url), 'utf8');

test('the reference fixture produces no warnings', () => {
  const { warnings } = verify(doc(), src());
  assert.deepEqual(warnings, [], `unexpected warnings: ${JSON.stringify(warnings, null, 2)}`);
});

test('a diagram with more than ten cues warns', () => {
  const d = doc();
  d.nodes[1].diagram.cueCount = 11;
  const { errors, warnings } = verify(d, src());
  assert.ok(warnings.some(w => w.code === 'CUE_OVERLOAD' && w.nodeId === 'scaled-dot-product'));
  assert.deepEqual(errors, []);
});

test('a prose block over 250 words warns', () => {
  const d = doc();
  d.nodes[1].spiral.concrete = Array.from({ length: 260 }, (_, i) => `word${i}`).join(' ');
  const { warnings } = verify(d, src());
  assert.ok(warnings.some(w => w.code === 'LONG_BLOCK'));
});

test('250 words split across two blocks does not warn', () => {
  const d = doc();
  const half = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
  d.nodes[1].spiral.concrete = `${half}\n\n${half}`;
  const { warnings } = verify(d, src());
  assert.ok(!warnings.some(w => w.code === 'LONG_BLOCK'));
});

test('three consecutive hooks with no connective warn', () => {
  const d = doc();
  d.nodes[1].hook = 'Then we compute the scores.';
  d.nodes[2].hook = 'Then we add more heads.';
  d.nodes[3].hook = 'Then we add position.';
  const { warnings } = verify(d, src());
  assert.ok(warnings.some(w => w.code === 'AND_THEN_CHAIN'));
});

test('hooks using but and therefore do not warn', () => {
  const { warnings } = verify(doc(), src());
  assert.ok(!warnings.some(w => w.code === 'AND_THEN_CHAIN'));
});

test('bold used for emphasis inside prose does not warn', () => {
  const d = doc();
  d.nodes[1].spiral.intuition =
    'There are several ways to do this. **SFT** imitates examples. ' +
    '**DPO** uses preference pairs. **PPO** optimises against a reward.';
  const { warnings } = verify(d, src());
  assert.ok(!warnings.some(w => w.code === 'TAXONOMY_WITHOUT_AXIS'),
    'emphasis is not a definitional list; flagging it trains readers to ignore the warning');
});

test('a definitional list of three siblings with no axis warns', () => {
  const d = doc();
  d.nodes[1].spiral.intuition =
    'Ways to do this:\n- **SFT** imitates examples.\n- **DPO** uses preference pairs.\n- **PPO** optimises a reward.';
  const { warnings } = verify(d, src());
  assert.ok(warnings.some(w => w.code === 'TAXONOMY_WITHOUT_AXIS' && w.nodeId === 'scaled-dot-product'));
});

test('the same list with an organising axis does not warn', () => {
  const d = doc();
  d.nodes[1].spiral.intuition =
    'They differ by how much machinery each one removes. **PPO** keeps everything. ' +
    '**GRPO** removes the critic. **DPO** removes the whole loop.';
  const { warnings } = verify(d, src());
  assert.ok(!warnings.some(w => w.code === 'TAXONOMY_WITHOUT_AXIS'));
});

test('a plain bulleted list without bolded terms does not warn', () => {
  const d = doc();
  d.nodes[1].spiral.intuition = 'Options:\n- alpha does one thing\n- beta does another\n- gamma does a third';
  const { warnings } = verify(d, src());
  assert.ok(!warnings.some(w => w.code === 'TAXONOMY_WITHOUT_AXIS'), 'a plain list is not a definitional taxonomy');
});

test('naming two siblings without an axis is fine', () => {
  const d = doc();
  d.nodes[1].spiral.intuition = 'Two things matter here: **queries** and **keys**.';
  const { warnings } = verify(d, src());
  assert.ok(!warnings.some(w => w.code === 'TAXONOMY_WITHOUT_AXIS'));
});

test('the real text that confused a reader is caught', () => {
  const d = doc();
  // verbatim from the node that prompted two rounds of "I do not get it"
  d.nodes[1].spiral.concrete = [
    'Post-training: one GPU can be enough, hours to days. The main methods:',
    '',
    '- **SFT** (supervised fine-tuning) - show it (question, good answer) pairs and train it to imitate them.',
    '- **DPO** - show it pairs where one answer is better, and train it to prefer the better one.',
    '- **PPO** and **GRPO** - reinforcement learning, where the model generates attempts and gets scored.',
  ].join('\n');
  const { warnings } = verify(d, src());
  assert.ok(warnings.some(w => w.code === 'TAXONOMY_WITHOUT_AXIS'),
    'the check must fire on the text that actually failed a reader');
});

test('a taxonomy in the concrete layer is caught, not just the intuition', () => {
  const d = doc();
  d.nodes[1].spiral.concrete = 'Three ways:\n- **alpha** does this\n- **beta** does that\n- **gamma** does the other';
  const { warnings } = verify(d, src());
  assert.ok(warnings.some(w => w.code === 'TAXONOMY_WITHOUT_AXIS' && /concrete/.test(w.message)));
});

test('a list whose axis is stated in the plural or as levels does not warn', () => {
  const d = doc();
  d.nodes[1].spiral.concrete =
    'The survey organises these along two axes. Three capability levels:\n' +
    '- **L1 Predictor** learns one-step transitions.\n' +
    '- **L2 Simulator** composes them into rollouts.\n' +
    '- **L3 Evolver** revises its own model.';
  const { warnings } = verify(d, src());
  assert.ok(!warnings.some(w => w.code === 'TAXONOMY_WITHOUT_AXIS'),
    'naming the dimension in the plural still names the dimension');
});

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

test('the wrong turn counts toward the budget', () => {
  const d = doc();
  const background = d.nodes.find(n => n.kind === 'background');
  background.spiral = { intuition: words(130), concrete: words(130) };
  background.wrongTurn = { belief: words(20), correction: words(30) };
  assert.ok(verify(d, src()).warnings.some(w => w.code === 'OVER_BUDGET' && w.nodeId === background.id));
});

test('an intuition that opens by naming a bold term warns; naming it after the idea does not', () => {
  const d = doc();
  d.nodes[1].spiral.intuition = 'The **softmax** turns scores into weights. More text follows.';
  assert.ok(verify(d, src()).warnings.some(w => w.code === 'NAME_FIRST' && w.nodeId === d.nodes[1].id));
  d.nodes[1].spiral.intuition = 'Turn scores into weights that sum to one. That step is the **softmax**.';
  assert.ok(!verify(d, src()).warnings.some(w => w.code === 'NAME_FIRST'));
});

test('the collapsed Details block does not count toward the visible budget but has its own cap', () => {
  const d = doc();
  const core = d.nodes.find(n => n.kind === 'main');
  core.spiral = { intuition: words(100), concrete: words(100), formal: words(240) };
  delete core.wrongTurn;
  let w = verify(d, src()).warnings;
  assert.ok(!w.some(x => x.nodeId === core.id && /BUDGET|DETAILS/.test(x.code)));
  core.spiral.formal = words(260);
  w = verify(d, src()).warnings;
  assert.ok(w.some(x => x.code === 'LONG_DETAILS' && x.nodeId === core.id));
});

test('narration, em dashes, unnamed sources and all-at-once diagrams each warn', () => {
  const d = doc();
  const n = d.nodes[1];
  n.hook = 'Here I am going to take this at face value.';
  n.spiral.concrete = 'It scales \u2014 by design. Researchers have shown it helps.';
  n.diagram = { mermaid: 'flowchart LR\n A-->B', alt: 'x', cueCount: 6 };
  const codes = new Set(verify(d, src()).warnings.filter(w => w.nodeId === n.id).map(w => w.code));
  for (const c of ['NARRATION', 'EM_DASH', 'UNNAMED_SOURCE', 'ALL_AT_ONCE']) assert.ok(codes.has(c), c);
});

test('a named, linked source and a stepped diagram pass', () => {
  const d = doc();
  const n = d.nodes[1];
  n.spiral.concrete = '[Vaswani et al.](https://arxiv.org/abs/1706.03762) found that scaling keeps gradients usable.';
  n.diagram = { alt: 'x', cueCount: 6, steps: [{ mermaid: 'flowchart LR\n A', alt: 'a' }, { mermaid: 'flowchart LR\n A-->B', alt: 'b' }] };
  const codes = verify(d, src()).warnings.filter(w => w.nodeId === n.id).map(w => w.code);
  assert.ok(!codes.includes('UNNAMED_SOURCE'));
  assert.ok(!codes.includes('ALL_AT_ONCE'));
});

test('a link counts as its title toward the word budget, not its URL', () => {
  assert.equal(visibleWords('[PostTrainBench](https://arxiv.org/abs/2603.08640) found it.'), 3);
  assert.equal(visibleWords('Linear [L21 s.3](file:///Users/me/My%20Course/lect21.pdf#page=3).'), 4);
  assert.equal(visibleWords('See [L05 s.18](sources.html#L05-18).'), 4);
});

test('a verification note in the explanation warns; in caveats it does not', () => {
  const d = doc();
  const n = d.nodes[1];
  const note = 'The full paper could not be opened, so the sizes come from a search snippet.';
  n.spiral.concrete = `${n.spiral.concrete}\n\n${note}`;
  assert.ok(verify(d, src()).warnings.some(w => w.code === 'CAVEAT_IN_BODY' && w.nodeId === n.id));
  n.spiral.concrete = n.spiral.concrete.replace(`\n\n${note}`, '');
  n.caveats = note;
  assert.ok(!verify(d, src()).warnings.some(w => w.code === 'CAVEAT_IN_BODY'));
});


test('every section has the same 300-word budget, and a solution has its own', () => {
  for (const id of ['prereq-dot-product', 'scaled-dot-product', 'positional-encoding']) {
    const d = doc();
    const n = d.nodes.find(x => x.id === id);
    delete n.wrongTurn;
    const over = () => verify(d, src()).warnings.filter(w => w.code === 'OVER_BUDGET' && w.nodeId === id).length;
    Object.assign(n.spiral, { intuition: words(150), concrete: words(150) });
    assert.equal(over(), 0, id);
    n.spiral.concrete = words(151);
    assert.equal(over(), 1, id);
    n.spiral.concrete = words(10);
    n.solution = words(301);
    assert.equal(over(), 1, id);
  }
});

test('one quick-check question per section', () => {
  const d = doc();
  d.nodes[1].quiz.check.push(structuredClone(d.nodes[1].quiz.check[0]));
  assert.ok(verify(d, src()).warnings.some(w => w.code === 'TOO_MANY_CHECKS' && w.nodeId === d.nodes[1].id));
});

test('a P0 section must name the claim it supports', () => {
  const d = doc();
  const n = d.nodes.find(x => x.priority === 0);
  n.supports = [9];
  assert.ok(verify(d, src()).errors.some(e => e.code === 'NO_CLAIM' && e.nodeId === n.id));
  delete n.supports;
  assert.ok(verify(d, src()).errors.some(e => e.code === 'NO_CLAIM'));
});

test('P0 is a few sections; none at all warns', () => {
  const d = doc();
  for (const n of d.nodes) if (n.priority === 0) n.priority = 1;
  assert.ok(verify(d, src()).warnings.some(w => w.code === 'NO_P0'));
  const many = Array.from({ length: 6 }, (_, i) => ({ ...structuredClone(doc().nodes[1]), id: `s${i}`, order: i + 1, priority: i < 4 ? 0 : 1 }));
  assert.ok(verify({ ...doc(), nodes: many }, src()).warnings.some(w => w.code === 'TOO_MANY_P0'));
});

test('more than eight umbrellas warns; sections under them do not count', () => {
  const at = (parentOf) => verify({ ...doc(), nodes: Array.from({ length: 9 }, (_, i) => ({ ...structuredClone(doc().nodes[1]), id: `s${i}`, order: i + 1, priority: i ? 1 : 0, parent: parentOf(i) })) }, src())
    .warnings.some(w => w.code === 'TOO_MANY_SKILLS');
  assert.equal(at(() => null), true);
  assert.equal(at((i) => i === 8 ? 's0' : null), false);
});

test('the largest tree each depth allows, with background on top, draws no warning about its size', () => {
  const main = doc().nodes[1];
  const background = doc().nodes[0];
  for (const [depth, details] of [['quick', 2], ['standard', 4], ['deep', 6]]) {
    const nodes = [background, { ...background, id: 'background-2' }];
    for (let u = 0; u < 8; u++) {
      nodes.push({ ...main, id: `u${u}`, parent: null, priority: u < 3 ? 0 : 1 });
      for (let d = 0; d < details; d++) nodes.push({ ...main, id: `u${u}-${d}`, parent: `u${u}`, priority: 1 });
    }
    const { warnings } = verify({ ...doc(), nodes: nodes.map((n, i) => ({ ...n, order: i + 1 })) }, src());
    assert.deepEqual(warnings.filter(w => /^TOO_MANY/.test(w.code)), [], depth);
  }
});
