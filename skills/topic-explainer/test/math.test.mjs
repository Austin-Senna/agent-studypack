import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderProse } from '../assets/lib/prose.js';
import { bundle } from '../assets/build.mjs';
import { renderQuickCheck } from '../assets/lib/render.js';
import { checkMath, visibleWords } from '../assets/verify.mjs';

const math = (html) => [...html.matchAll(/<(span|div) class="math( math-display)?" data-math>([\s\S]*?)<\/\1>/g)].map(m => ({ tag: m[1], display: Boolean(m[2]), tex: m[3] }));

test('inline math is set aside for the typesetter, TeX untouched', () => {
  const out = renderProse('The mean is $\\bar{x} = \\frac{1}{n}\\sum_i x_i$ here.');
  assert.deepEqual(math(out), [{ tag: 'span', display: false, tex: '\\bar{x} = \\frac{1}{n}\\sum_i x_i' }]);
  assert.match(out, /^<p>The mean is <span/);
});

test('markdown inside math is left alone, and still applies around it', () => {
  const out = renderProse('**So** $a*b*c$ and $x_1 * x_2$ with `code`');
  assert.deepEqual(math(out).map(m => m.tex), ['a*b*c', 'x_1 * x_2']);
  assert.match(out, /<strong>So<\/strong>/);
  assert.match(out, /<code>code<\/code>/);
  assert.doesNotMatch(out, /<em>/);
});

test('math is escaped like any other text', () => {
  assert.deepEqual(math(renderProse('$P(X < 3) & 1$')).map(m => m.tex), ['P(X &lt; 3) &amp; 1']);
});

test('dollar amounts are not math', () => {
  for (const text of ['It costs $5 and $10 more.', 'a $ b $ c', 'paid \\$3 for $n$ items']) {
    const out = renderProse(text);
    if (text.startsWith('paid')) {
      assert.deepEqual(math(out).map(m => m.tex), ['n']);
      assert.match(out, /paid \$3 for/);
    } else {
      assert.deepEqual(math(out), [], text);
    }
  }
});

test('a displayed equation is its own block, on one line or several', () => {
  const one = renderProse('Before\n$$E[X] = \\sum_x x\\,p(x)$$\nAfter');
  assert.deepEqual(math(one), [{ tag: 'div', display: true, tex: 'E[X] = \\sum_x x\\,p(x)' }]);
  assert.match(one, /^<p>Before<\/p><div[\s\S]*<\/div><p>After<\/p>$/);

  const many = renderProse('$$\n\\begin{aligned}\na &= b \\\\\n  &= c\n\\end{aligned}\n$$');
  assert.deepEqual(math(many), [{ tag: 'div', display: true, tex: '\\begin{aligned}\na &amp;= b \\\\\n  &amp;= c\n\\end{aligned}' }]);
});

test('display math inside a sentence stays inside its paragraph', () => {
  const out = renderProse('so $$x = 1$$ holds');
  assert.deepEqual(math(out), [{ tag: 'span', display: true, tex: 'x = 1' }]);
});

test('math works in list items and table cells', () => {
  assert.equal(math(renderProse('- first $a$\n- second $b$')).length, 2);
  assert.equal(math(renderProse('| x | y |\n|---|---|\n| $\\mu$ | $\\sigma^2$ |')).length, 2);
});

test('a fenced block keeps dollars as written', () => {
  assert.deepEqual(math(renderProse('```\n$x$ and $$y$$\n```')), []);
});

test('the page bundle carries the typesetter', () => {
  assert.match(bundle(), /function watchMath/);
});

const node = (more) => ({ id: 'a', title: 'A', kind: 'main', priority: 0, parent: null, order: 1, hook: 'h', spiral: { intuition: 'i' }, sources: [], ...more });

test('the quick check typesets math in the stem, the options and their reasons', () => {
  const check = { type: 'tf', stem: 'Is $\\sigma^2$ a variance?', options: [{ text: 'True', correct: true, why: 'yes, $\\sigma^2$' }, { text: 'False', correct: false, why: 'no' }] };
  const nodes = [node({ quiz: { check: [check] } })];
  assert.equal(math(renderQuickCheck(nodes, {})).length, 1);
  assert.equal(math(renderQuickCheck(nodes, { a: 0 })).length, 2);
});

test('the verifier fails TeX that cannot be typeset, and passes TeX that can', () => {
  const slips = (text) => { const errors = []; checkMath({ nodes: [node({ spiral: { intuition: text } })] }, errors); return errors.map(e => e.code); };
  assert.deepEqual(slips('fine $\\frac{a}{b}$ and $$\\begin{aligned} a &= \\{1\\} \\end{aligned}$$ and $5 or $10'), []);
  assert.deepEqual(slips('open $\\frac{a}{b$ brace'), ['MATH_BROKEN']);
  assert.deepEqual(slips('$$\\begin{aligned} a &= b$$'), ['MATH_BROKEN']);
  assert.deepEqual(slips('text\n$$\na = b\n\nmore text'), ['MATH_UNCLOSED']);
  assert.deepEqual(slips('```\n$$ not math\n```'), []);
});

test('a formula counts as one word of the budget', () => {
  assert.equal(visibleWords('the mean $\\bar{x} = \\frac{1}{n} \\sum_{i=1}^{n} x_i$ of it'), 5);
});
