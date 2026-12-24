// The chat panel's DOM: one conversation for the whole pack, in two modes. What the tutor does
// next is decided in lib/tutor.js; this file samples, streams, and shows.
import { buildTurns, promptBudget, copyForError, isFatal, tierLabel, toolStatus, nextTier, appendTurns } from './lib/ask.js';
import { searchChunks, formatExcerpts, catalog } from './lib/sources.js';
import { nextReveal } from './lib/typing.js';
import { clampChat, chatMax, chatWidthForKey, CHAT_MIN } from './lib/layout.js';
import { takeTurn, askingOrder, nextSection, parseCommand, addRecall, weakestAreas, levelOf, TARGET_LEVEL } from './lib/tutor.js';
import { tutorTurns, gradePrompt } from './lib/prompts.js';
import { packTools, sectionText, backgroundFor, whyAsked, findSection } from './lib/pack.js';
import { saveState, readSaveState } from './lib/savestate.js';
import { sameDoc } from './lib/storage.js';
import { renderProse, escapeHtml } from './lib/prose.js';
import { renderLevelChange } from './lib/levels.js';
import { renderPanel, renderProgress, renderNotes, renderRecall, renderSaveSheet } from './lib/panel.js';

const WIDE = 1100; // px: from here the panel starts open, since the tutor is the main way to study
const SAID = { start: 'Quiz me.', skip: 'Skip.', tell: 'Just tell me.', example: 'Show me an example.', harder: 'Harder.', easier: 'Easier.', why: 'Why this question?' };

// The panel ships absent and every page is complete without it: a page opened where Claude cannot
// answer must never show a control that cannot work. Nothing is sampled until the reader asks.
export async function startChat(app) {
  let sample = await window.claude?.use?.('sample');
  if (!sample) return;
  const { docs, topics } = app;
  const sections = topics.flatMap(t => t.sections);
  const titleOf = (ref) => sections.find(s => s.ref === ref)?.title ?? ref;
  const limits = await sample.limits?.().catch(() => null);
  const maxBytes = promptBudget(limits?.maxPromptBytes);
  let toolsOk = Boolean(limits?.tools);
  let imageLimits = limits?.images ?? null;
  let attached = [];       // images for the next message only
  let controller = null;   // set while an answer is coming: one exchange at a time
  let activeTyping = null; // the answer still being revealed, so Stop can finish it at once
  let shownThread = null;  // the thread as last painted, to notice one saved elsewhere

  const root = document.documentElement;
  const panel = document.createElement('aside');
  panel.className = 'chat';
  panel.id = 'chat';
  panel.setAttribute('aria-label', 'Tutor and chat');
  panel.innerHTML = renderPanel({ tutor: app.tutorMode, tier: docs.get('ui').modelTier });
  const toggle = document.createElement('button');
  toggle.className = 'chat-toggle';
  toggle.type = 'button';
  toggle.textContent = app.tutorMode ? 'Tutor' : 'Ask Claude';
  toggle.setAttribute('aria-controls', 'chat');
  document.body.append(panel, toggle);

  const $ = (sel) => panel.querySelector(sel);
  const thread = $('[data-thread]');
  const input = $('[data-input]');
  const send = $('[data-send]');
  const model = $('[data-chat-model]');
  const sheet = $('[data-sheet-body]');
  const file = $('[data-file]');
  const grow = autoGrow(input);

  const mode = () => app.tutorMode ? docs.get('chat').mode ?? 'tutor' : 'ask';
  const savedThread = () => docs.get('chat').thread ?? [];
  const notes = () => docs.get('chat').notes ?? topics.map(t => t.diagnostic).filter(Boolean).join('\n');
  // The notes as Claude gets them: the reader's text, plus what is still going wrong.
  const notesForModel = () => [notes(), ...app.tutor().misconceptions.filter(m => !m.fixed).map(m => `- ${titleOf(m.node)}: ${m.text}`)].filter(Boolean).join('\n');
  const ctx = () => ({ order: askingOrder(sections, { topic: app.topicId, ticks: app.ticks() }), finals: sections.filter(s => s.priority === 0).map(s => s.ref) });

  wireOpening();
  wireResize();
  wireComposer();
  wireSheets();
  restoreThread();
  paintMode();
  paintSaved();
  docs.onChange(() => { paintAbout(); paintSaved(); if (!controller && savedThread() !== shownThread) restoreThread(); });
  addEventListener('section-change', paintAbout);
  if (app.tutorMode) {
    app.quizMe = (ref) => { setOpen(true); docs.set('chat', { mode: 'tutor' }); paintMode(); return tutorTurn({ action: 'redirect', ref }, `Quiz me on ${titleOf(ref)}.`); };
    app.onQuizReady?.();
  }

  // ---- The panel itself ----

  function setOpen(open, { focus = true } = {}) {
    panel.hidden = !open;
    toggle.hidden = open;
    toggle.setAttribute('aria-expanded', String(open));
    root.classList.toggle('chat-open', open);
    // preventScroll: focusing inside the panel would otherwise scroll the page behind it.
    if (open && focus) input.focus({ preventScroll: true });
  }
  function wireOpening() {
    const choose = (open) => { setOpen(open); docs.set('ui', { chatOpen: open }); };
    toggle.addEventListener('click', () => choose(true));
    $('[data-chat-close]').addEventListener('click', () => choose(false));
    setOpen(innerWidth >= WIDE && (docs.get('ui').chatOpen ?? true), { focus: false });
  }

  function paintMode() {
    for (const b of panel.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode()));
    for (const e of panel.querySelectorAll('[data-empty]')) e.hidden = e.dataset.empty !== mode() || thread.childElementCount > 0;
    $('[data-steering]').hidden = mode() !== 'tutor' || !thread.childElementCount;
    input.placeholder = mode() === 'tutor' ? 'Answer the tutor…' : 'Ask about the pack…';
    input.setAttribute('aria-label', input.placeholder);
    paintAbout();
  }
  function paintAbout() {
    const pending = app.tutor().pending;
    const first = startRef();
    $('[data-chat-about]').innerHTML = mode() === 'ask' ? `Reading: <b>${escapeHtml(app.here().title)}</b>`
      : pending ? `Asking about: ${sectionLink(pending.node)}` : first ? `Starts with: ${sectionLink(first)}` : '';
  }
  function paintSaved() { $('[data-saved]').textContent = docs.connected() ? 'Saved to your account' : 'Saved in this browser'; }
  function sectionLink(ref) { return `<a href="${escapeHtml(app.href(ref))}">${escapeHtml(titleOf(ref))}</a>`; }

  // The panel's width: dragged on its left edge or set with the arrow keys there, kept within what
  // leaves the reading column usable, and remembered in this browser.
  function viewportWidth() { return root.clientWidth || innerWidth; }
  function sidebarWidth() { return document.querySelector('.sidebar')?.getBoundingClientRect().width ?? 0; }
  function applyWidth(width = docs.get('ui').chatWidth) {
    const w = clampChat(width, viewportWidth(), sidebarWidth());
    if (w === null) { root.style.removeProperty('--chat'); return null; }
    root.style.setProperty('--chat', `${w}px`);
    const handle = $('[data-chat-resize]');
    handle.setAttribute('aria-valuenow', String(w));
    handle.setAttribute('aria-valuemin', String(CHAT_MIN));
    handle.setAttribute('aria-valuemax', String(chatMax(viewportWidth(), sidebarWidth())));
    return w;
  }
  function wireResize() {
    const handle = $('[data-chat-resize]');
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      document.body.classList.add('is-resizing');
      let width = null;
      const move = (ev) => { width = applyWidth(viewportWidth() - ev.clientX); };
      const up = () => {
        handle.removeEventListener('pointermove', move);
        document.body.classList.remove('is-resizing');
        if (width) docs.set('ui', { chatWidth: width });
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up, { once: true });
      handle.addEventListener('pointercancel', up, { once: true });
    });
    handle.addEventListener('keydown', (e) => {
      const w = chatWidthForKey(panel.getBoundingClientRect().width, e.key, { shift: e.shiftKey, viewport: viewportWidth(), sidebar: sidebarWidth() });
      if (w === null) return;
      e.preventDefault();
      docs.set('ui', { chatWidth: applyWidth(w) });
    });
    addEventListener('resize', () => applyWidth());
    applyWidth();
  }

  function wireComposer() {
    const form = $('[data-form]');
    model.addEventListener('change', () => docs.set('ui', { modelTier: model.value }));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
      if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault(); // cycles the model instead of moving focus backwards
        model.value = nextTier(model.value);
        model.dispatchEvent(new Event('change'));
      }
    });
    // One button: Send when idle, Stop while an answer is coming.
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (controller) { stopExchange(); return; }
      const text = input.value.trim();
      if (!text && !attached.length) return;
      input.value = '';
      grow();
      const sent = await (mode() === 'ask' ? ask(text || 'What does this image show?') : typed(text || 'My answer is in the image.'));
      if (sent !== false) return;
      input.value = [text, input.value].filter(Boolean).join('\n'); // ahead of anything typed since
      grow();
    });
    for (const b of panel.querySelectorAll('[data-mode]')) b.addEventListener('click', () => { docs.set('chat', { mode: b.dataset.mode }); paintMode(); input.focus(); });
    for (const b of panel.querySelectorAll('[data-quick]')) b.addEventListener('click', () => ask(b.dataset.quick));
    for (const b of panel.querySelectorAll('[data-act]')) b.addEventListener('click', () => act(b.dataset.act));
    $('[data-ask-about]').addEventListener('click', () => { input.value = 'Ask me about '; input.focus(); });
    $('[data-chat-clear]').addEventListener('click', () => {
      stopExchange();
      docs.set('chat', { thread: [] });
      app.saveTutor({ ...app.tutor(), pending: null });
      restoreThread();
    });

    // Images: attached, pasted or dropped, sent with this message and not kept after it.
    $('[data-attach]').hidden = !imageLimits;
    file.accept = imageLimits?.mediaTypes?.join(',') ?? 'image/*';
    $('[data-attach]').addEventListener('click', () => file.click());
    file.addEventListener('change', () => { attach(file.files); file.value = ''; });
    input.addEventListener('paste', (e) => { if (attach(e.clipboardData.files)) e.preventDefault(); });
    panel.addEventListener('dragover', (e) => { if (imageLimits) e.preventDefault(); });
    panel.addEventListener('drop', (e) => { if (attach(e.dataTransfer.files)) e.preventDefault(); });
  }
  function attach(files) {
    if (!imageLimits) return false;
    const { mediaTypes, maxCount = 1, maxInputBytes = Infinity } = imageLimits;
    const images = [...files].filter(f => mediaTypes ? mediaTypes.includes(f.type) : f.type.startsWith('image/'));
    const fits = images.filter(f => f.size <= maxInputBytes);
    if (fits.length < images.length) addTurn({ role: 'error', content: `That image is over ${Math.floor(maxInputBytes / 2 ** 20)} MB.` });
    if (attached.length + fits.length > maxCount) addTurn({ role: 'error', content: `One message takes ${maxCount} image${maxCount === 1 ? '' : 's'}.` });
    attached = [...attached, ...fits].slice(0, maxCount);
    paintAttached();
    return images.length > 0;
  }
  function paintAttached() {
    const box = $('[data-attached]');
    for (const img of box.querySelectorAll('img')) URL.revokeObjectURL(img.src);
    box.hidden = !attached.length;
    box.replaceChildren(...attached.map((f, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.title = 'Remove this image';
      const img = document.createElement('img');
      img.src = URL.createObjectURL(f);
      img.alt = f.name;
      b.append(img);
      b.addEventListener('click', () => { attached = attached.filter((_, j) => j !== i); paintAttached(); });
      return b;
    }));
  }

  // ---- The views over the thread: progress, notes, recall, save state ----

  function openSheet(kind) {
    const open = sheet.dataset.kind !== kind;
    sheet.dataset.kind = open ? kind : '';
    sheet.hidden = !open;
    panel.classList.toggle('has-sheet', open);
    for (const b of panel.querySelectorAll('[data-sheet]')) b.setAttribute('aria-expanded', String(open && b.dataset.sheet === kind));
    if (open) paintSheet();
  }
  function paintSheet() {
    const tutor = app.tutor();
    sheet.innerHTML = {
      progress: () => renderProgress(topics, tutor, app.href),
      notes: () => renderNotes(notes(), tutor.misconceptions, titleOf),
      recall: () => renderRecall(topics, tutor.recall),
      save: () => renderSaveSheet(saveState(app.title, topics, tutor, notes())),
    }[sheet.dataset.kind]();
  }
  function wireSheets() {
    for (const b of panel.querySelectorAll('[data-sheet]')) b.addEventListener('click', () => openSheet(b.dataset.sheet));
    sheet.addEventListener('change', (e) => { if (e.target.matches('[data-notes]')) docs.set('chat', { notes: e.target.value }); });
    sheet.addEventListener('click', async (e) => {
      const drop = e.target.closest('[data-drop-note]');
      if (drop) {
        const tutor = app.tutor();
        app.saveTutor({ ...tutor, misconceptions: tutor.misconceptions.filter((_, i) => i !== Number(drop.dataset.dropNote)) });
        paintSheet();
      }
      if (e.target.closest('[data-save-copy]')) {
        const block = $('[data-save-block]');
        const copied = await navigator.clipboard.writeText(block.value).then(() => true, () => false);
        if (!copied) block.select();
        $('[data-save-status]').textContent = copied ? 'Copied.' : 'The clipboard is not available here. The text is selected: copy it by hand.';
      }
      if (e.target.closest('[data-restore]')) restore($('[data-restore-block]').value);
    });
  }
  function restore(text) {
    const saved = readSaveState(text, app.tutor(), sections);
    if (!saved) return false;
    app.saveTutor(saved.tutor);
    if (saved.notes) docs.set('chat', { notes: saved.notes });
    if (sheet.dataset.kind) openSheet(sheet.dataset.kind);
    keep({ role: 'note', content: 'Saved state restored.' });
    paintMode();
    return true;
  }

  // ---- The thread ----

  // Scroll the message list, never the page, and only when the reader is already at the bottom, so
  // reading back is not yanked away.
  function nearBottom(el) { return el.scrollHeight - el.scrollTop - el.clientHeight < 48; }
  function follow(el, wasNear) { if (wasNear) el.scrollTop = el.scrollHeight; }

  function addTurn(entry, { before = null } = {}) {
    const wasNear = nearBottom(thread);
    const el = document.createElement('div');
    el.className = `turn ${{ user: 'q', assistant: 'a', note: 'note', level: 'level' }[entry.role] ?? 'err'}`;
    if (entry.role === 'assistant') {
      el.innerHTML = '<div class="turn-status" data-status hidden>'
        + '<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>'
        + '<span data-status-text></span></div><div class="turn-body" data-body></div>'
        + '<p class="turn-meta" data-meta hidden></p>';
      el.querySelector('[data-body]').innerHTML = renderProse(entry.content ?? '');
      setMeta(el, entry);
    } else if (entry.role === 'user') {
      el.innerHTML = `<div class="turn-body">${renderProse(entry.content)}</div>${entry.images ? `<p class="turn-images">${entry.images} image${entry.images === 1 ? '' : 's'} attached</p>` : ''}`;
    } else if (entry.role === 'level') {
      el.innerHTML = renderLevelChange(entry, titleOf(entry.node));
    } else if (entry.reread) {
      el.innerHTML = `Worth rereading: ${entry.reread.map(r => `<a href="${escapeHtml(app.href(r.ref))}">${escapeHtml(r.title)}</a>`).join(', ')}`;
    } else {
      el.textContent = entry.content;
    }
    if (before) before.before(el); else thread.append(el);
    follow(thread, wasNear || entry.role === 'user');
    return el;
  }
  // Show a line and keep it in the saved conversation.
  function keep(...entries) {
    for (const e of entries) addTurn(e);
    shownThread = appendTurns(savedThread(), ...entries);
    docs.set('chat', { thread: shownThread });
  }

  function setStatus(el, text) {
    const status = el.querySelector('[data-status]');
    status.hidden = !text;
    if (text) el.querySelector('[data-status-text]').textContent = text;
  }

  // Under a tutor message, the section its question is on; under an answer, what it drew on.
  function setMeta(el, { sources: used = [], tier, note, node }) {
    const meta = el.querySelector('[data-meta]');
    const parts = [];
    if (node) parts.push(`On ${sectionLink(node)}`);
    if (used.length) parts.push(escapeHtml(`Sources: ${used.join(' · ')}`));
    if (note) parts.push(escapeHtml(note));
    else if (tier && !node) parts.push(escapeHtml(tierLabel(tier)));
    meta.innerHTML = parts.join(' · ');
    meta.hidden = !parts.length;
  }

  function restoreThread() {
    shownThread = savedThread();
    thread.innerHTML = '';
    for (const t of shownThread) addTurn(t);
    thread.scrollTop = thread.scrollHeight;
    paintMode();
  }

  // Streams arrive in chunks a few times a second; showing each chunk as it lands reads as lurching
  // jumps. Instead keep a target, and reveal it word by word each animation frame (lib/typing.js).
  // Reduced-motion readers get the text as it arrives.
  function typewriter(body, thread) {
    const instant = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let target = '';
    let shown = 0;
    let last = 0;
    let frame = 0;
    let settle = null;
    const paint = () => {
      const wasNear = nearBottom(thread);
      body.innerHTML = renderProse(target.slice(0, shown));
      follow(thread, wasNear);
    };
    const tick = (now) => {
      shown = nextReveal(shown, target, last ? Math.min(now - last, 100) : 16);
      last = now;
      paint();
      if (shown < target.length) frame = requestAnimationFrame(tick);
      else { frame = 0; last = 0; settle?.(); settle = null; }
    };
    return {
      set(text) {
        target = text;
        if (instant) { shown = text.length; paint(); return; }
        if (!frame && shown < target.length) frame = requestAnimationFrame(tick);
      },
      // Resolves once everything received is on screen, so the sources line lands after the text.
      done() { return shown >= target.length ? Promise.resolve() : new Promise(r => { settle = r; }); },
      stop() { cancelAnimationFrame(frame); frame = 0; shown = target.length; paint(); settle?.(); settle = null; },
    };
  }

  // Grows with the text until 40% of the screen, then scrolls; the latest line always stays in view.
  function autoGrow(input) {
    const grow = () => {
      const max = Math.round(window.innerHeight * 0.4);
      input.style.height = 'auto';
      input.style.height = `${Math.min(input.scrollHeight, max)}px`;
      input.style.overflowY = input.scrollHeight > max ? 'auto' : 'hidden';
    };
    input.addEventListener('input', grow);
    return grow;
  }

  function stopExchange() { controller?.abort(); activeTyping?.stop(); }

  // One exchange: show the reader's message, stream Claude's reply, and keep both only once the
  // reply has fully arrived. `plan` builds the turn list (the tutor grades the answer there first)
  // and says how to commit the result. Returns false when nothing was kept, so a typed message can
  // go back in the input; the images it carried go back here.
  async function exchange(asked, plan) {
    if (!sample || controller) return false;
    const images = attached;
    if (images.length) asked.images = images.length;
    attached = [];
    paintAttached();
    const askedEl = addTurn(asked);
    const answerEl = addTurn({ role: 'assistant', content: '' });
    const body = answerEl.querySelector('[data-body]');
    const status = (text) => setStatus(answerEl, text);
    status('Thinking');
    paintMode();

    const tier = model.value;
    controller = new AbortController();
    send.textContent = 'Stop';
    send.classList.add('is-stop');
    const typing = typewriter(body, thread);
    activeTyping = typing;
    const used = new Set();
    try {
      const pack = await app.loadPack();
      const options = { signal: controller.signal, cache: false, modelTier: tier }; // cache: a conversation must not replay a stale answer
      if (images.length) options.images = images;
      // Each tool reports what it is doing, so a long multi-round answer never looks frozen.
      const tools = !toolsOk ? [] : packTools(pack, { levels: (ref) => levelOf(app.tutor(), ref), ticks: app.ticks() }).map(tool => ({
        ...tool,
        execute: async (args, ctx) => {
          status(toolStatus(tool.name, args, pack.sources));
          const result = await tool.execute(args, ctx);
          for (const r of [].concat(result)) if (r?.label) used.add(r.label);
          status('Thinking');
          return result;
        },
      }));
      if (tools.length) options.tools = tools;
      const { turns, commit } = await plan({ pack, options, status, used });
      const { text, truncated, modelTierApplied } = await sample(turns, {
        ...options,
        onText: ({ text }) => { status(''); typing.set(text); },
      });
      typing.set(text);
      await typing.done();
      const said = [];
      if (modelTierApplied && modelTierApplied !== tier) said.push(`Answered by ${tierLabel(modelTierApplied)}; ${tierLabel(tier)} is not available on this plan`);
      if (truncated) said.push('Cut short: ask for less at a time');
      commit({ role: 'assistant', content: text, sources: [...used], tier: modelTierApplied ?? tier, note: said.join('. ') || undefined }, answerEl);
    } catch (e) {
      attached = [...images, ...attached];
      failed(e, typing, askedEl, answerEl);
      return false;
    } finally {
      controller = null;
      activeTyping = null;
      send.textContent = 'Send';
      send.classList.remove('is-stop');
      paintMode();
    }
  }

  function failed(e, typing, askedEl, answerEl) {
    setStatus(answerEl, '');
    if (e?.text) typing.set(e.text);
    typing.stop(); // show what may be kept at once; a stopped answer should not keep typing
    if (!e?.text) { askedEl.remove(); answerEl.remove(); }
    if (e?.code === 'tools_unavailable') toolsOk = false;
    if (e?.code === 'images_unavailable') { imageLimits = null; attached = []; $('[data-attach]').hidden = true; }
    paintAttached();
    const copy = copyForError(e?.code);
    if (copy) addTurn({ role: 'error', content: copy });
    // A permanent refusal means this view can never sample: remove everything that would fail.
    if (isFatal(e?.code)) {
      sample = null;
      setOpen(false);
      toggle.hidden = true;
      app.quizMe = null;
      app.onQuizReady?.();
    }
  }

  // ---- Ask ----

  function ask(question) {
    const here = app.here();
    const history = savedThread().filter(t => t.role === 'user' || t.role === 'assistant');
    const asked = { role: 'user', content: question };
    return exchange(asked, async ({ pack, used }) => {
      // Retrieval happens here, not in Claude, so answers are grounded even where tools are
      // unavailable. A content-free prompt ("Explain this more simply") falls back to the title.
      let hits = searchChunks(pack.chunks, question, 4);
      if (!hits.length) hits = searchChunks(pack.chunks, `${question} ${here.title}`, 4);
      for (const h of hits) used.add(h.label);
      return {
        turns: buildTurns(here.ref ? sectionText(pack, here.ref) : `Page: ${here.title}\n\n${here.text}`, history, question, {
          catalog: catalog(pack.sources), excerpts: formatExcerpts(hits), notes: notesForModel(), maxBytes,
        }),
        commit: (entry, el) => { setMeta(el, entry); save(asked, entry); },
      };
    });
  }
  function save(...entries) {
    shownThread = appendTurns(savedThread(), ...entries);
    docs.set('chat', { thread: shownThread });
  }

  // ---- Tutor ----

  // What the reader typed: a pasted saved state, a command, or an answer.
  function typed(text) {
    if (/SAVE STATE:/.test(text) && restore(text)) return;
    const command = attached.length ? null : parseCommand(text);
    if (command) return act(command.action, { said: text, about: command.about });
    return tutorTurn({ action: 'answer', ref: startRef() }, text);
  }

  async function act(action, { said = SAID[action], about = '' } = {}) {
    if (controller) return;
    if (action === 'progress' || action === 'save') { if (sheet.dataset.kind !== action) openSheet(action); return; }
    if (action === 'why' || action === 'redirect') {
      const pack = await app.loadPack().catch(() => null);
      if (!pack) { addTurn({ role: 'error', content: copyForError('pack_unavailable') }); return false; }
      if (action === 'redirect') {
        const found = findSection(pack, about);
        if (found) return tutorTurn({ action, ref: found.ref }, said);
        keep({ role: 'user', content: said }, { role: 'note', content: 'No section matches that. Progress lists them all.' });
        return;
      }
      const { pending } = app.tutor();
      if (pending) { keep({ role: 'user', content: said }, { role: 'assistant', content: whyAsked(pack, pending.node), node: pending.node }); return; }
    }
    return tutorTurn({ action, ref: startRef() }, said);
  }

  // Where the tutor starts when no question is open: the section in view while it is below target,
  // else the first in asking order.
  function startRef() {
    const { order } = ctx();
    const { ref } = app.here();
    return order.includes(ref) && levelOf(app.tutor(), ref) < TARGET_LEVEL ? ref : nextSection(app.tutor(), order) ?? order[0];
  }

  function tutorTurn(turn, said) {
    const before = app.tutor();
    const asked = { role: 'user', content: said };
    const history = savedThread().filter(t => t.role === 'user' || t.role === 'assistant');
    const question = history.findLast(t => t.node)?.content ?? '';
    return exchange(asked, async ({ pack, options, status }) => {
      const known = (ref) => pack.byRef.has(ref);
      if (before.pending && !known(before.pending.node)) before.pending = null; // a section since removed
      const section = (ref) => ({ title: pack.byRef.get(ref).title, text: sectionText(pack, ref) });
      let raw = null;
      if (turn.action === 'answer' && before.pending) {
        // The answer is graded first, into JSON, and the transition decides what that grade means.
        // Claude then only words the move it is handed.
        status('Checking your answer');
        const prompt = gradePrompt(section(before.pending.node), question, said, {
          kind: before.pending.kind, notes: notesForModel(),
          overview: pack.topics.map(t => t.meta.claimSummary).join('\n'),
          sections: pack.sections.map(s => `${s.ref} ${s.title}`).join('\n'),
        });
        try {
          raw = await sample.json(prompt, options);
        } catch (e) {
          if (e?.code !== 'invalid_json') throw e; // an unreadable grade is no grade
        }
        status('Thinking');
      }
      const step = takeTurn(before, { ...turn, raw }, { ...ctx(), known });
      const { node } = step.move;
      const hits = searchChunks(pack.chunks, `${section(node).title} ${turn.action === 'answer' ? said : ''}`, 3);
      const missed = step.graded && step.graded.result !== 'correct' ? backgroundFor(pack, step.graded.node) : [];
      return {
        turns: tutorTurns(section(node), history, said, step.move, {
          catalog: catalog(pack.sources), excerpts: formatExcerpts(hits), notes: notesForModel(),
          difficulty: step.tutor.difficulty, answered: before.pending && before.pending.node !== node ? section(before.pending.node) : null,
          titleOf, weak: weakestAreas(step.tutor, sections), seed: pack.byRef.get(node).node.quiz?.ask ?? '', maxBytes,
        }),
        commit: (entry, el) => {
          let next = step.tutor;
          // A quick check answered, or another device heard from, while the reply was streaming.
          for (const [ref, live] of Object.entries(app.tutor().skills)) {
            if (!sameDoc(live, before.skills[ref]) && sameDoc(next.skills[ref], before.skills[ref])) next.skills[ref] = live;
          }
          if (step.graded?.answer && question) next = addRecall(next, step.graded.node, question.trim().split(/\n\s*\n/).at(-1), step.graded.answer);
          const notes = [
            ...step.changes.map(c => ({ role: 'level', ...c })),
            ...(missed.length ? [{ role: 'note', reread: missed.map(({ ref, title }) => ({ ref, title })) }] : []),
          ];
          for (const n of notes) addTurn(n, { before: el });
          const reply = { ...entry, node, tier: undefined };
          setMeta(el, reply);
          follow(thread, true);
          save(asked, ...notes, reply);
          app.saveTutor(next, step.changes);
          if (sheet.dataset.kind) paintSheet();
        },
      };
    });
  }
}
