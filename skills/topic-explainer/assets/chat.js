// The chat panel's DOM: one conversation for the whole pack, where the reader answers the tutor and
// asks questions of their own. One turn is worked out in lib/step.js; this file streams and shows it.
import { promptBudget, copyForError, isFatal, tierLabel, toolStatus, nextTier, appendTurns } from './lib/ask.js';
import { nextReveal } from './lib/typing.js';
import { clampChat, chatMax, chatWidthForKey, CHAT_MIN } from './lib/layout.js';
import { askingOrder, startSection, parseCommand, levelOf } from './lib/tutor.js';
import { planStep, keepLive } from './lib/step.js';
import { packTools, whyAsked, findSection, codeNamed, withOwn } from './lib/pack.js';
import { saveState, readSaveState } from './lib/savestate.js';
import { renderProse, inline, escapeHtml, titleLink } from './lib/prose.js';
import { renderLevelChange } from './lib/levels.js';
import { renderPanel, renderProgress } from './lib/panel.js';

const WIDE = 1100; // px: from here the panel starts open, since the tutor is the main way to study
const SAID = { start: 'Quiz me.', skip: 'Skip.', tell: 'Just tell me.', example: 'Show me an example.', harder: 'Harder.', easier: 'Easier.', why: 'Why this question?', accept: 'Yes.', decline: 'No.' };

// The panel ships absent and every page is complete without it: a page opened where Claude cannot
// answer must never show a control that cannot work. Nothing is sampled until the reader asks.
export async function startChat(app) {
  let sample = await window.claude?.use?.('sample');
  if (!sample) return;
  const { docs, topics } = app;
  const sections = topics.flatMap(t => t.sections);
  const titleOf = (ref) => sections.flatMap(s => [s, ...s.parts]).find(s => s.ref === ref)?.title ?? app.tutor().own[ref]?.title ?? ref;
  const limits = await sample.limits?.().catch(() => null);
  const maxBytes = promptBudget(limits?.maxPromptBytes);
  let toolsOk = Boolean(limits?.tools);
  let imageLimits = limits?.images ?? null;
  let attached = [];       // images for the next message only
  let controller = null;   // set while an answer is coming: one exchange at a time
  let activeTyping = null; // the answer still being revealed, so Stop can finish it at once
  let cleared = false;     // Clear was pressed during this exchange, so none of it is kept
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

  const savedThread = () => docs.get('chat').thread ?? [];
  const offered = () => savedThread().at(-1)?.offer; // the skill just offered; it lapses with the next message
  const notes = () => docs.get('chat').notes ?? topics.map(t => t.diagnostic).filter(Boolean).join('\n');
  // The notes as Claude gets them: the reader's text, plus what is still going wrong.
  const notesForModel = () => [notes(), ...app.tutor().misconceptions.filter(m => !m.fixed).map(m => `- ${titleOf(m.node)}: ${m.text}`)].filter(Boolean).join('\n');
  const inView = () => { const { ref, umbrella } = app.here(); return ref ?? umbrella; };
  const ctx = () => ({ order: askingOrder(sections, { topic: app.openTopic, ticks: app.ticks() }), sections });

  wireOpening();
  wireResize();
  wireComposer();
  restoreThread();
  paintOpen();
  docs.onChange(() => { paintOpen(); if (!controller && savedThread() !== shownThread) restoreThread(); });
  addEventListener('section-change', paintOpen);
  if (app.tutorMode) {
    app.quizMe = (ref) => { setOpen(true); return say({ action: 'redirect', ref }, `Quiz me on ${titleOf(ref)}.`); };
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

  // Everything that follows from whether the tutor has a question open.
  function paintOpen() {
    const { pending } = app.tutor();
    const first = app.tutorMode && startSection(app.tutor(), inView(), ctx());
    $('[data-empty]').hidden = thread.childElementCount > 0;
    if (app.tutorMode) $('[data-offer]').hidden = !offered() || Boolean(controller);
    input.placeholder = pending ? 'Answer or ask…' : 'Ask…';
    input.setAttribute('aria-label', input.placeholder);
    // Steering acts on the open question; without one there is only starting.
    for (const b of panel.querySelectorAll('[data-menu] [data-act]')) b.hidden = (b.dataset.act === 'start') === Boolean(pending);
    const about = $('[data-chat-about]');
    about.innerHTML = pending ? `Asking about: ${sectionLinks(pending)}` : first ? `Starts with: ${sectionLink(first)}` : '';
    about.hidden = !about.innerHTML;
  }
  function sectionLink(ref) { return linkTo({ ref, title: titleOf(ref) }); }
  function sectionLinks({ node, partner }) { return [node, partner].filter(Boolean).map(sectionLink).join(' and '); }
  function linkTo({ ref, title }) { return titleLink(app.href(ref), title); }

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
      const sent = await typed(text || (app.tutor().pending ? 'My answer is in the image.' : 'What does this image show?'));
      if (sent !== false) return;
      input.value = [text, input.value].filter(Boolean).join('\n'); // ahead of anything typed since
      grow();
    });
    for (const b of panel.querySelectorAll('[data-act]')) b.addEventListener('click', () => act(b.dataset.act));
    if (app.tutorMode) wireMenu();
    const confirmClear = (asking) => { $('[data-chat-clear]').hidden = asking; $('[data-clear-confirm]').hidden = !asking; $(asking ? '[data-clear-no]' : '[data-chat-clear]').focus(); };
    $('[data-chat-clear]').addEventListener('click', () => {
      $('[data-clear-what]').textContent = `Delete this conversation${app.tutor().pending ? ' and the open question' : ''}?`;
      confirmClear(true);
    });
    $('[data-clear-no]').addEventListener('click', () => confirmClear(false));
    $('[data-clear-yes]').addEventListener('click', () => {
      confirmClear(false);
      stopExchange();
      cleared = true;
      docs.set('chat', { thread: [] });
      app.saveTutor({ ...app.tutor(), pending: null });
      restoreThread();
    });

    sheet.addEventListener('click', (e) => {
      const own = e.target.closest('[data-quiz-me]');
      if (!own || controller) return;
      toggleProgress();
      app.quizMe(own.dataset.quizMe);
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
  function wireMenu() {
    const menu = $('[data-menu]');
    menu.addEventListener('beforetoggle', () => {
      const at = $('[data-steer]').getBoundingClientRect();
      menu.style.left = `${at.left}px`;
      menu.style.bottom = `${innerHeight - at.top + 14}px`;
    });
    menu.addEventListener('click', () => menu.hidePopover());
    $('[data-ask-about]').addEventListener('click', () => { input.value = 'Ask me about '; input.focus(); });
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

  // ---- Progress, over the thread ----

  function toggleProgress() {
    sheet.hidden = !sheet.hidden;
    panel.classList.toggle('has-sheet', !sheet.hidden);
    $('[data-act="progress"]').setAttribute('aria-expanded', String(!sheet.hidden));
    paintProgress();
  }
  function paintProgress() { if (!sheet.hidden) sheet.innerHTML = renderProgress(topics, app.tutor(), app.href); }

  function restore(text) {
    const saved = readSaveState(text, app.tutor(), sections);
    if (!saved) return false;
    app.saveTutor(saved.tutor);
    if (saved.notes) docs.set('chat', { notes: saved.notes });
    keep({ role: 'note', content: 'Saved state restored.' });
    paintOpen();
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
      el.innerHTML = `Worth rereading: ${entry.reread.map(linkTo).join(', ')}`;
    } else {
      el.innerHTML = inline(escapeHtml(entry.content));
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

  // Under a tutor message, the section or two its question is on and the code it names; under an
  // answer, what it drew on.
  function setMeta(el, { sources: used = [], tier, note, node, partner, code = [] }) {
    const meta = el.querySelector('[data-meta]');
    const parts = [];
    if (node) parts.push(`On ${sectionLinks({ node, partner })}`);
    if (code.length) parts.push(`Code: ${code.map(linkTo).join(', ')}`);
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
    paintOpen();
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
  // reply has fully arrived. Returns false when nothing was kept, so a typed message can go back in
  // the input; the images it carried go back here.
  async function say(turn, said) {
    if (!sample || controller) return false;
    const before = app.tutor();
    const history = savedThread().filter(t => t.role === 'user' || t.role === 'assistant');
    const asked = { role: 'user', content: said };
    const images = attached;
    if (images.length) asked.images = images.length;
    attached = [];
    paintAttached();
    const askedEl = addTurn(asked);
    const answerEl = addTurn({ role: 'assistant', content: '' });
    const body = answerEl.querySelector('[data-body]');
    const status = (text) => setStatus(answerEl, text);
    status('Thinking');

    const tier = model.value;
    controller = new AbortController();
    paintOpen();
    cleared = false;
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
      const step = await planStep({
        sample, pack, tutor: before, turn, said, history, ...ctx(), here: app.here(), notes: notesForModel(), options, maxBytes, status,
      });
      if (step.lines) {
        answerEl.remove();
        for (const line of step.lines) addTurn(line);
        save(asked, ...step.lines);
        return;
      }
      if (!step.node) used.clear(); // an answer names what it drew on, not what telling it from an attempt took
      for (const label of step.sources) used.add(label);
      const { text, truncated, modelTierApplied } = await sample(step.turns, {
        ...options,
        onText: ({ text }) => { status(''); typing.set(text); },
      });
      typing.set(text);
      await typing.done();
      if (cleared) return;
      const notes = [];
      if (modelTierApplied && modelTierApplied !== tier) notes.push(`Answered by ${tierLabel(modelTierApplied)}; ${tierLabel(tier)} is not available on this plan`);
      if (truncated) notes.push('Cut short: ask for less at a time');
      const code = step.node ? codeNamed(withOwn(pack, step.tutor), [step.node, step.partner].filter(Boolean), text) : [];
      const reply = { role: 'assistant', content: text, node: step.node, partner: step.partner, code, sources: [...used], tier: modelTierApplied ?? tier, note: notes.join('. ') || undefined };
      app.saveTutor(keepLive(step.tutor, before, app.tutor()), step.changes); // first, so a new skill has its title below
      for (const n of step.above) addTurn(n, { before: answerEl });
      setMeta(answerEl, reply);
      for (const n of step.below) addTurn(n);
      follow(thread, true);
      save(asked, ...step.above, reply, ...step.below);
      paintProgress();
    } catch (e) {
      attached = [...images, ...attached];
      failed(e, typing, askedEl, answerEl);
      return false;
    } finally {
      controller = null;
      activeTyping = null;
      send.textContent = 'Send';
      send.classList.remove('is-stop');
      paintOpen();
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

  function save(...entries) {
    shownThread = appendTurns(savedThread(), ...entries);
    docs.set('chat', { thread: shownThread });
  }

  // What the reader typed: a pasted saved state, a command, or a message.
  function typed(text) {
    if (/SAVE STATE:/.test(text) && restore(text)) return;
    const command = attached.length || !app.tutorMode ? null : parseCommand(text, { offered: Boolean(offered()) });
    if (command) return act(command.action, { said: text, about: command.about });
    return say({ action: 'answer' }, text);
  }

  async function act(action, { said = SAID[action], about = '' } = {}) {
    if (controller) return;
    if (action === 'progress') return toggleProgress();
    if (action === 'save') {
      const text = saveState(app.title, topics, app.tutor(), notes());
      const copied = await navigator.clipboard?.writeText(text).then(() => true, () => false);
      addTurn({ role: 'assistant', content: `\`\`\`\n${text}\n\`\`\``, note: copied ? 'Copied' : undefined });
      return;
    }
    if (action === 'why' || action === 'redirect') {
      const pack = await app.loadPack().catch(() => null);
      if (!pack) { addTurn({ role: 'error', content: copyForError('pack_unavailable') }); return false; }
      if (action === 'redirect') {
        const found = findSection(pack, about);
        return say({ action, ref: found?.ref, about }, said);
      }
      const { pending } = app.tutor();
      if (pending) { keep({ role: 'user', content: said }, { role: 'assistant', content: whyAsked(pack, pending) }); return; }
    }
    return say({ action, ref: inView(), offer: offered() }, said);
  }
}
