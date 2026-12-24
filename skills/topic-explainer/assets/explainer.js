// The topic page's DOM: sections, sidebar, references, quick check. Everything it decides is
// decided in lib/; the conversation is chat.js.
import { buildTree, ancestorsOf } from './lib/tree.js';
import { quickCheck, isRight } from './lib/quiz.js';
import { buildRefs } from './lib/refs.js';
import { applyPageSignal, umbrellaOf } from './lib/tutor.js';
import { toggleTick, checksOf, saveCheck } from './lib/state.js';
import { sameDoc } from './lib/storage.js';
import { renderLevelStrip } from './lib/levels.js';
import { renderSidebar, renderSection, renderMasthead, renderQuickCheck, renderRefs, stepIndex } from './lib/render.js';

const QUICK_CHECK = 'quick-check';

export function startPage(app) {
  const { doc, docs, topicId } = app;
  const nodes = doc.nodes;
  const byId = new Map(nodes.map(n => [n.id, n]));
  const refs = buildRefs(nodes);
  const content = document.getElementById('content');
  const tree = document.getElementById('tree');
  const find = document.getElementById('find');
  const refOf = (id) => `${topicId}#${id}`;
  // Pages in reading order: each top-level section with what is under it, then the quick check.
  const roots = buildTree(nodes);
  const views = [...roots.map(r => r.node.id), ...(quickCheck(nodes).length ? [QUICK_CHECK] : [])];
  const rootOf = (id) => id === QUICK_CHECK ? id : ancestorsOf(nodes, id)[0]?.id ?? id;
  const target = () => byId.has(location.hash.slice(1)) || location.hash === `#${QUICK_CHECK}` ? location.hash.slice(1) : null;
  let currentId = target() ?? views[0];
  let shownChecks = null; // the answers the open quick check was painted with
  let mermaidLib = null; // loaded on first use; declared before the first render() reads it

  document.querySelector('.doc-title').textContent = doc.meta?.title ?? '';
  document.getElementById('masthead').innerHTML = renderMasthead(doc.meta ?? {});
  wireTheme();
  wireSidebar();
  render();

  app.here = () => {
    if (currentId === QUICK_CHECK) return { ref: null, title: 'Quick check', text: content.innerText.slice(0, 8000) };
    return { ref: refOf(currentId), title: byId.get(currentId).title };
  };
  app.onQuizReady = () => render({ keepScroll: true }); // the chat can ask now: offer it on each section

  docs.onChange(() => {
    paintTree();
    paintLevels();
    if (currentId === QUICK_CHECK && !sameDoc(checksOf(docs, topicId), shownChecks)) paintQuickCheck();
  });
  document.addEventListener('level-change', ({ detail: { node, from, to } }) => {
    const id = node.split('#')[1];
    if (!node.startsWith(`${topicId}#`)) return;
    for (const el of document.querySelectorAll(`[data-row="${CSS.escape(id)}"] > .tree-row .lvl, [data-strip="${CSS.escape(node)}"], #tree .meter-bar`)) {
      el.classList.add(to > from ? 'just-up' : 'just-down');
    }
  });

  addEventListener('hashchange', () => { if (target()) { currentId = target(); render({ moved: true }); } });

  document.addEventListener('keydown', (e) => {
    // The target is not always an Element: a keydown with nothing focused targets the document
    // itself, which has no .closest(), and a throw here kills navigation silently.
    if (e.target instanceof Element && e.target.closest('input, textarea, select, .chat')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight' || e.key === 'j') go(1);
    if (e.key === 'ArrowLeft' || e.key === 'k') go(-1);
    if (e.key === '/') { e.preventDefault(); find.focus(); }
  });
  function go(delta) {
    const next = views[views.indexOf(rootOf(currentId)) + delta];
    if (next) location.hash = next;
  }

  // Looking something up: the sidebar narrows to sections whose title or text has every word typed.
  const searchable = new Map(nodes.map(n => [n.id, JSON.stringify([n.title, n.hook, n.spiral, n.wrongTurn, n.solution]).toLowerCase()]));
  function filterTree() {
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (id) => words.every(w => searchable.get(id).includes(w));
    tree.classList.toggle('is-filtering', words.length > 0);
    // A match inside a child keeps its parents in view.
    for (const li of tree.querySelectorAll('[data-row]')) li.hidden = ![li, ...li.querySelectorAll('[data-row]')].some(x => hit(x.dataset.row));
    if (words.length) for (const d of tree.querySelectorAll('.tree-extra')) d.open = true;
  }
  find.addEventListener('input', filterTree);
  find.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { find.value = ''; filterTree(); find.blur(); }
    if (e.key !== 'Enter') return;
    const first = [...tree.querySelectorAll('[data-row]:not([hidden])')].find(li => !li.querySelector('[data-row]:not([hidden])'));
    if (first) location.hash = first.dataset.row;
  });

  tree.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mark]');
    if (!btn) return;
    toggleTick(docs, refOf(btn.dataset.mark));
    tree.querySelector(`[data-mark="${CSS.escape(btn.dataset.mark)}"]`)?.focus();
  });

  content.addEventListener('click', (e) => {
    const ref = e.target.closest('[data-ref]');
    if (ref) return showRef(ref);
    const quiz = e.target.closest('[data-quiz-me]');
    if (quiz) return app.quizMe(quiz.dataset.quizMe);
    const option = e.target.closest('[data-option]');
    if (option) return answer(option.closest('[data-check]').dataset.check, Number(option.dataset.option));
    const step = e.target.closest('[data-step-go]');
    if (step) return showStep(step);
    const figure = e.target.closest('.paper-figure img, .diagram svg');
    if (figure) enlarge(figure);
  });

  function answer(id, chosen) {
    if (saveCheck(docs, topicId, id, chosen)) {
      const { sections } = app.topics.find(t => t.id === topicId);
      const { tutor, changes } = applyPageSignal(app.tutor(), umbrellaOf(sections, refOf(id)), isRight(byId.get(id).quiz.check[0], chosen));
      app.saveTutor(tutor, changes);
    }
    content.querySelector(`[data-check="${CSS.escape(id)}"] a`)?.focus({ preventScroll: true });
  }

  // The popover opens beside the number that was clicked, kept inside the window.
  function showRef(btn) {
    const pop = document.getElementById(`ref-${btn.dataset.ref}`);
    pop.togglePopover();
    const at = btn.getBoundingClientRect();
    const box = pop.getBoundingClientRect();
    const below = at.bottom + 8 + box.height < innerHeight;
    pop.style.left = `${Math.max(12, Math.min(at.left - 24, innerWidth - box.width - 12))}px`;
    pop.style.top = `${below ? at.bottom + 8 : Math.max(12, at.top - box.height - 8)}px`;
  }

  // Step-by-step diagrams (rule 9.9): Back / Next show one step at a time. A step's Mermaid is
  // drawn the first time it is shown, since Mermaid cannot lay out a hidden element.
  function showStep(btn) {
    const fig = btn.closest('.diagram-steps');
    const panels = [...fig.querySelectorAll('.diagram-step')];
    const current = panels.findIndex(p => !p.hidden);
    const next = stepIndex(current, Number(btn.dataset.stepGo), panels.length);
    panels.forEach((p, i) => { p.hidden = i !== next; });
    for (const pre of panels[next].querySelectorAll('[data-mermaid-deferred]')) {
      pre.removeAttribute('data-mermaid-deferred');
      pre.setAttribute('data-mermaid', '');
    }
    drawMermaid(panels[next]);
    fig.querySelector('[data-step-go="-1"]').disabled = next === 0;
    fig.querySelector('[data-step-go="1"]').disabled = next === panels.length - 1;
    fig.querySelector('.step-count').textContent = `Step ${next + 1} of ${panels.length}`;
  }

  // Figures are capped to the text column; a click shows one full size. Esc or any click closes it.
  function enlarge(target) {
    const overlay = document.createElement('div');
    overlay.className = 'lightbox';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'Enlarged figure');
    const panel = document.createElement('div');
    panel.className = 'lightbox-panel';
    panel.append(target.cloneNode(true));
    overlay.append(panel);
    const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (k) => { if (k.key === 'Escape') close(); };
    overlay.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.append(overlay);
  }

  function rowMap() { return app.tutorMode ? new Map(app.rows(topicId).map(r => [r.ref.split('#')[1], r])) : null; }

  function paintTree() {
    const ticked = new Set([...app.ticks()].filter(r => r.startsWith(`${topicId}#`)).map(r => r.split('#')[1]));
    tree.innerHTML = renderSidebar(nodes, { currentId, rows: rowMap(), ticked, answers: checksOf(docs, topicId) });
    filterTree();
  }

  function paintQuickCheck() {
    shownChecks = checksOf(docs, topicId);
    content.innerHTML = renderQuickCheck(nodes, shownChecks);
  }

  // Only the strips: repainting the section would close what the reader has open in it.
  function paintLevels() {
    for (const [id, row] of rowMap() ?? []) {
      const strip = content.querySelector(`[data-strip="${CSS.escape(refOf(id))}"]`);
      if (!strip) continue;
      strip.outerHTML = renderLevelStrip(row, { quiz: Boolean(app.quizMe) });
    }
  }

  function render({ keepScroll = false, moved = false } = {}) {
    paintTree();
    const rootId = rootOf(currentId);
    const root = roots.find(r => r.node.id === rootId);
    const open = keepScroll ? [...content.querySelectorAll('details')].map(d => d.open) : []; // what the reader has unfolded
    document.title = `${byId.get(currentId)?.title ?? 'Quick check'} · ${doc.meta?.title ?? ''}`;
    if (root) {
      const shown = [...idsUnder(root)].flatMap(id => refs.byNode.get(id));
      content.innerHTML = renderSection(root, { refs, rows: rowMap(), quizRef: app.quizMe && refOf }) + renderRefs([...new Set(shown)]);
    } else {
      paintQuickCheck();
    }
    content.querySelectorAll('details').forEach((d, i) => { if (open[i]) d.open = true; });
    document.getElementById('masthead').hidden = rootId !== views[0];
    const at = views.indexOf(rootId);
    wirePager('.prev', views[at - 1]);
    wirePager('.next', views[at + 1]);
    drawMermaid(content);
    dispatchEvent(new Event('section-change'));
    if (keepScroll) return;
    const inside = currentId !== rootId && document.getElementById(currentId);
    if (inside) {
      for (let d = inside.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
      inside.scrollIntoView();
    }
    // On a phone the contents sit above the section: having picked one, start at the section.
    else if (moved && matchMedia('(max-width: 720px)').matches) content.scrollIntoView();
    else scrollTo(0, 0);
  }

  function* idsUnder({ node, children }) {
    yield node.id;
    for (const c of children) yield* idsUnder(c);
  }

  // Mermaid loads from the CDN only when a node actually has a Mermaid diagram, and takes its colours
  // from the page's own tokens so diagrams match the theme. If it cannot load, the reader gets the
  // diagram's description instead of raw Mermaid source.
  async function drawMermaid(root) {
    const blocks = [...root.querySelectorAll('[data-mermaid]')];
    if (!blocks.length) return;
    try {
      mermaidLib ??= (await import('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs')).default;
      const css = getComputedStyle(document.documentElement);
      const v = (name) => css.getPropertyValue(name).trim();
      mermaidLib.initialize({
        startOnLoad: false, securityLevel: 'strict', theme: 'base',
        fontFamily: 'ui-sans-serif, system-ui, sans-serif',
        themeVariables: {
          background: v('--bg'), fontSize: '14px',
          primaryColor: v('--accent-soft'), primaryTextColor: v('--ink'), primaryBorderColor: v('--accent'),
          secondaryColor: v('--surface'), tertiaryColor: v('--surface'), tertiaryBorderColor: v('--border'),
          lineColor: v('--ink-soft'), textColor: v('--ink'), mainBkg: v('--accent-soft'), nodeBorder: v('--accent'),
          clusterBkg: v('--surface'), clusterBorder: v('--border'), edgeLabelBackground: v('--bg'),
          noteBkgColor: v('--surface'), noteTextColor: v('--ink'), noteBorderColor: v('--border'),
        },
      });
      await mermaidLib.run({ nodes: blocks.filter(b => b.isConnected) });
    } catch {
      for (const b of blocks) {
        const p = document.createElement('p');
        p.className = 'diagram-fallback';
        p.textContent = b.dataset.alt ?? '';
        b.replaceWith(p);
      }
    }
  }

  function wirePager(sel, id) {
    const el = document.querySelector(sel);
    el.hidden = !id;
    if (!id) return;
    const title = byId.get(id)?.title ?? 'Quick check';
    el.href = `#${id}`;
    el.textContent = sel === '.prev' ? `← ${title}` : `${title} →`;
  }

  // Contents fold away to a thin rail; the choice is remembered in this browser.
  function wireSidebar() {
    const btn = document.getElementById('sidebar-toggle');
    const apply = () => {
      const collapsed = Boolean(docs.get('ui').sidebarCollapsed);
      document.body.classList.toggle('sidebar-collapsed', collapsed);
      btn.setAttribute('aria-expanded', String(!collapsed));
      btn.textContent = collapsed ? '»' : '«';
      btn.title = collapsed ? 'Show contents' : 'Hide contents';
      dispatchEvent(new Event('resize')); // the chat's widest size depends on it
    };
    btn.addEventListener('click', () => { docs.set('ui', { sidebarCollapsed: !docs.get('ui').sidebarCollapsed }); apply(); });
    apply();
  }

  // The app switches the theme. Mermaid bakes colours in when it draws, so redraw in the new one.
  function wireTheme() {
    document.getElementById('theme-toggle').addEventListener('click', () => render({ keepScroll: true }));
  }
}
