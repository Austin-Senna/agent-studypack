// The topic page as HTML strings. No DOM access, no storage, no side effects.
import { buildTree, linearOrder } from './tree.js';
import { roleOf, isMainIdea, PRIORITY_NAMES } from './schema.js';
import { quickCheck, checkCounts, isRight } from './quiz.js';
import { escapeHtml, inline, linkable, refMark, renderProse } from './prose.js';
import { renderLevel, renderLevelStrip, renderMeter, renderQuizMe } from './levels.js';

const GROUP_NAMES = { background: 'Background', main: 'Main' };

// `rows` maps an umbrella's id to its level row, or is null when the tutor is off. `ticked`
// holds the sections the reader ticked: their own "read it, think I get it", never evidence.
export function renderSidebar(nodes, { currentId, rows = null, ticked = new Set(), answers = {} } = {}) {
  const item = ({ node, children }) => {
    const id = escapeHtml(node.id);
    const on = ticked.has(node.id);
    const classes = `tree-item${node.id === currentId ? ' is-current' : ''}`;
    const role = roleOf(node) === 'idea' ? '' : `<span class="tree-role">${escapeHtml(roleOf(node))}</span>`;
    const priority = isMainIdea(node) ? `<span class="tree-p" title="${PRIORITY_NAMES[node.priority]}">P${node.priority}</span> ` : '';
    const kids = children.length ? `<ul class="tree-children">${children.map(item).join('')}</ul>` : '';
    return `<li data-row="${id}"><div class="tree-row"><button type="button" class="mark" data-mark="${id}" aria-pressed="${on}" aria-label="Read: ${escapeHtml(node.title)}" title="Read"></button>`
      + `<a href="#${id}" class="${classes}"${node.id === currentId ? ' aria-current="true"' : ''}><span class="label">${priority}${escapeHtml(node.title)}${role}</span>${rows?.has(node.id) ? renderLevel(rows.get(node.id)) : ''}</a></div>${kids}</li>`;
  };
  const roots = buildTree(nodes);
  const groups = Object.entries(GROUP_NAMES).map(([kind, name]) => {
    const mine = roots.filter(r => r.node.kind === kind);
    if (!mine.length) return '';
    const extra = mine.filter(r => r.node.priority === 2);
    const all = linearOrder(nodes).filter(n => n.kind === kind);
    return `
    <p class="tree-group">${name}<span>${all.filter(n => ticked.has(n.id)).length}/${all.length} read</span></p>
    <ul class="tree-root">${mine.filter(r => r.node.priority !== 2).map(item).join('')}</ul>
    ${extra.length ? `<details class="tree-extra"${extra.some(r => r.node.id === currentId) ? ' open' : ''}><summary>Supplemental (${extra.length})</summary><ul class="tree-root">${extra.map(item).join('')}</ul></details>` : ''}`;
  }).join('');
  const questions = quickCheck(nodes);
  const count = checkCounts(questions, answers);
  const check = questions.length ? `
    <a href="#quick-check" class="tree-group tree-check${currentId === 'quick-check' ? ' is-current' : ''}">Quick check<span>${count.answered}/${count.total}</span></a>` : '';
  return `${rows ? renderMeter([...rows.values()]) : ''}${groups}${check}`;
}

export function renderMasthead(meta) {
  const sources = (meta.sources ?? []).map(s => linkable(s.url)
    ? `<li><a href="${escapeHtml(s.url)}">${escapeHtml(s.label)}</a></li>`
    : `<li>${escapeHtml(s.label)}</li>`).join('');
  return `
    <header class="masthead">
      <h1>${escapeHtml(meta.title ?? '')}</h1>
      <p class="claim">${escapeHtml(meta.claimSummary ?? '')}</p>
      <ul class="sources">${sources}</ul>
    </header>`;
}

// One drawing: Mermaid source (drawn in the page by explainer.js) or hand-drawn inline SVG.
function renderDrawing(d, { deferred = false } = {}) {
  if (d.mermaid) {
    // A hidden step is not handed to Mermaid until it is shown: Mermaid lays out a hidden element
    // at zero size.
    return `<pre class="mermaid" ${deferred ? 'data-mermaid-deferred' : 'data-mermaid'} data-alt="${escapeHtml(d.alt)}">${escapeHtml(d.mermaid)}</pre>`;
  }
  return d.svg ?? '';
}

// A diagram is one drawing, or (rule 9.9) a short series of steps where each redraws the last
// and adds one part, so the reader watches the system assemble instead of meeting it whole.
// Steps show one at a time behind Back / Next; every step stays in the DOM for print and search.
// Clamp a step move to the series. Pure, so the stepper's edges are testable.
export function stepIndex(current, delta, total) {
  return Math.min(Math.max(0, current + delta), Math.max(0, total - 1));
}

export function renderDiagram(diagram) {
  if (!diagram) return '';
  const steps = Array.isArray(diagram.steps) && diagram.steps.length ? diagram.steps : null;
  if (!steps) {
    return `
    <figure class="diagram${diagram.mermaid ? ' diagram-mermaid' : ''}">${renderDrawing(diagram)}
      <figcaption class="sr-only">${escapeHtml(diagram.alt)}</figcaption>
    </figure>`;
  }
  const panels = steps.map((st, i) => `
      <div class="diagram-step${st.mermaid ? ' diagram-mermaid' : ''}" data-step="${i}"${i ? ' hidden' : ''}>
        ${renderDrawing(st, { deferred: i > 0 })}
        <p class="step-caption">${inline(escapeHtml(st.caption ?? ''))}</p>
        <span class="sr-only">${escapeHtml(st.alt ?? '')}</span>
      </div>`).join('');
  return `
    <figure class="diagram diagram-steps" data-steps="${steps.length}">
      ${panels}
      <div class="step-controls">
        <button type="button" class="step-btn" data-step-go="-1" disabled>Back</button>
        <span class="step-count" aria-live="polite">Step 1 of ${steps.length}</span>
        <button type="button" class="step-btn" data-step-go="1">Next</button>
      </div>
      <figcaption class="sr-only">${escapeHtml(diagram.alt ?? '')}</figcaption>
    </figure>`;
}

// Rule 6.22: what the author could not verify. Small, grey and collapsed: it matters for trust,
// but it is not part of the explanation.
export function renderCaveats(caveats) {
  const text = String(caveats ?? '').trim();
  if (!text) return '';
  return `
      <details class="caveats">
        <summary>What could not be checked</summary>
        ${renderProse(text)}
      </details>`;
}

// Reference popovers for the sections in view: where the claim comes from, the source's own words
// when the author copied them, and a link. The page itself quotes nothing.
export function renderRefs(refs) {
  return refs.map(r => `
    <aside class="ref-pop" id="ref-${r.n}" popover>
      <p class="ref-label"><b>[${r.n}]</b> ${escapeHtml(r.label)}</p>
      ${r.locator ? `<p class="ref-locator">${escapeHtml(r.locator)}</p>` : ''}
      ${r.passage ? `<blockquote>${escapeHtml(r.passage)}</blockquote>` : ''}
      ${linkable(r.url) ? `<a href="${escapeHtml(r.url)}">Open the source</a>` : ''}
    </aside>`).join('');
}

// One top-level section with everything under it, so looking an idea up shows its example and
// problem in place. Supplemental children stay folded. `quizRef` gives a section's pack-wide ref, once
// the chat can ask about it.
export function renderSection({ node, children }, { refs, rows = null, quizRef = null }, depth = 0) {
  const kids = children.map(c => c.node.priority === 2 ? `
      <details class="extra" id="${escapeHtml(c.node.id)}"><summary>${escapeHtml(c.node.title)} <span class="kicker">P2 supplemental</span></summary>
        ${renderSection(c, { refs, rows, quizRef }, depth + 1)}</details>`
    : `<div class="child" id="${escapeHtml(c.node.id)}">${renderSection(c, { refs, rows, quizRef }, depth + 1)}</div>`).join('');
  return renderNode(node, { refs: refs.byNode.get(node.id), row: rows?.get(node.id), quiz: quizRef?.(node.id), depth }) + kids;
}

function kicker(node) {
  const role = roleOf(node) === 'idea' ? '' : `<span class="role role-${escapeHtml(roleOf(node))}">${escapeHtml(roleOf(node))}</span>`;
  const place = node.kind === 'main' ? `<b>P${node.priority}</b> ${PRIORITY_NAMES[node.priority]}` : 'Background';
  return `<p class="kicker">${place}${role}</p>`;
}

export function renderNode(node, { refs = [], row = null, quiz = null, depth = 0 } = {}) {
  const refOf = (url) => refs.find(r => escapeHtml(r.url) === url)?.n ?? null;
  const prose = (text) => renderProse(text, refOf);
  const line = (text) => inline(escapeHtml(text), refOf);
  const h = depth ? 'h3' : 'h2';

  // The build inlines each figure src as a data URI, so the page stays one self-contained file. The
  // credit line is not optional: these are someone else's figures.
  const figures = (node.figures ?? []).map(f => `
    <figure class="paper-figure">
      <img src="${escapeHtml(f.src)}" alt="${escapeHtml(f.alt)}" loading="lazy">
      <figcaption>${f.caption ? `${inline(escapeHtml(f.caption))} ` : ''}<span class="credit">${
        f.url ? `<a href="${escapeHtml(f.url)}">${escapeHtml(f.credit)}</a>` : escapeHtml(f.credit)}</span></figcaption>
    </figure>`).join('');

  const wrongTurn = node.wrongTurn ? `
    <aside class="wrong-turn">
      <p class="belief">${line(String(node.wrongTurn.belief).replace(/[\s.…]+$/, ''))}…</p>
      <p class="correction">${line(node.wrongTurn.correction)}</p>
    </aside>` : '';

  return `
    <article class="node" data-kind="${escapeHtml(node.kind)}" data-node="${escapeHtml(node.id)}">
      <header>
        ${kicker(node)}
        <${h}>${escapeHtml(node.title)}</${h}>
        <p class="hook">${line(node.hook)} <span class="node-refs">${refs.map(r => refMark(r.n)).join('')}</span></p>
        ${row ? renderLevelStrip(row, { quiz }) : depth && quiz && roleOf(node) === 'idea' ? renderQuizMe(quiz) : ''}
      </header>
      <div class="layer">${prose(node.spiral?.intuition)}</div>
      ${renderDiagram(node.diagram)}
      ${figures}
      ${node.spiral?.concrete ? `<div class="layer">${prose(node.spiral.concrete)}</div>` : ''}
      ${node.solution ? `
      <details class="layer solution">
        <summary>Show solution</summary>
        ${prose(node.solution)}
      </details>` : ''}
      ${node.spiral?.formal ? `
      <details class="layer layer-formal">
        <summary>Details</summary>
        ${prose(node.spiral.formal)}
      </details>` : ''}
      ${wrongTurn}
      ${renderCaveats(node.caveats)}
    </article>`;
}

// The quick check: one question per P0 section. Nothing says which option is right until the reader
// picks; then every option shows its reason, right and wrong alike.
export function renderQuickCheck(nodes, answers) {
  const questions = quickCheck(nodes);
  const { total, answered, right } = checkCounts(questions, answers);
  const items = questions.map(({ node, check }) => {
    const chosen = answers[node.id];
    const done = chosen !== undefined;
    const options = check.options.map((o, i) => done ? `
        <li class="option is-done${o.correct ? ' is-correct' : ''}${i === chosen ? ' is-chosen' : ''}">
          <span class="option-text">${inline(escapeHtml(o.text))}${i === chosen ? '<em>your pick</em>' : ''}</span>
          <span class="option-why">${inline(escapeHtml(o.why))}</span></li>`
      : `<li><button type="button" class="option" data-option="${i}">${inline(escapeHtml(o.text))}</button></li>`).join('');
    const after = !done ? '<button type="button" class="link-button" data-option="-1">I don\'t know</button>'
      : `<p class="check-after"><b>${isRight(check, chosen) ? 'Right.' : chosen < 0 ? 'Now you know.' : 'Not quite.'}</b> <a href="#${escapeHtml(node.id)}">${isRight(check, chosen) ? '' : 'Reread: '}${escapeHtml(node.title)}</a></p>`;
    return `
      <li class="check" data-check="${escapeHtml(node.id)}" data-state="${!done ? 'open' : isRight(check, chosen) ? 'right' : 'missed'}">
        <p class="check-stem">${inline(escapeHtml(check.stem))}</p>
        <ul class="options${check.type === 'tf' ? ' is-tf' : ''}">${options}</ul>
        ${after}
      </li>`;
  }).join('');
  return `
    <article class="node quick-check">
      <header>
        <h2>Quick check</h2>
        ${answered ? `<p class="hook">${right} right of ${answered} answered, ${total} in all</p>` : ''}
      </header>
      <ol class="checks">${items}</ol>
    </article>`;
}
