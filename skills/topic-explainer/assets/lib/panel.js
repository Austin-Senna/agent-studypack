// The chat panel as HTML strings: the frame, and the progress view that opens inside it.
import { QUICK_PROMPTS, MODEL_TIERS } from './ask.js';
import { skillRows } from './tutor.js';
import { escapeHtml } from './prose.js';
import { renderLevel, renderMeter } from './levels.js';

const STEERING = [
  ['skip', 'Skip', 'Move on. Nothing is recorded.'],
  ['why', 'Why this question?', 'Which section and claim it serves'],
  ['example', 'Show me an example', 'One worked example, then a re-test'],
  ['tell', 'Just tell me', 'The answer, then a re-test'],
  ['easier', 'Easier', ''],
  ['harder', 'Harder', ''],
];

export function renderPanel({ tutor = true, tier = 'default' } = {}) {
  const tiers = MODEL_TIERS.map(t => `<option value="${t.id}"${t.id === tier ? ' selected' : ''}>${escapeHtml(t.label)}</option>`).join('');
  return `
    <div class="chat-resize" data-chat-resize role="separator" aria-orientation="vertical" aria-label="Resize the chat panel" tabindex="0"></div>
    <header class="chat-head">
      <div class="chat-modes" role="group" aria-label="Mode">
        ${tutor ? '<button type="button" data-mode="tutor">Tutor</button>' : ''}
        <button type="button" data-mode="ask">Ask</button>
      </div>
      <div class="chat-actions">
        ${tutor ? '<button class="chat-icon" type="button" data-act="progress" aria-expanded="false">Progress</button>' : ''}
        <button class="chat-icon" type="button" data-chat-clear title="Clear the conversation">Clear</button>
        <button class="chat-icon chat-close" type="button" data-chat-close aria-label="Collapse chat">×</button>
      </div>
    </header>
    <p class="chat-about" data-chat-about></p>
    <div class="sheet" data-sheet-body hidden></div>
    <div class="thread" data-thread aria-live="polite"></div>
    <div class="chat-empty" data-empty="tutor">
      <button type="button" class="btn is-primary" data-act="start">Quiz me</button>
    </div>
    <div class="chat-empty" data-empty="ask">
      <div class="chips">${QUICK_PROMPTS.map(p => `<button class="chip" type="button" data-quick="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join('')}</div>
    </div>
    <div class="chips steering" data-steering>${STEERING.map(([id, name, title]) =>
      `<button class="chip" type="button" data-act="${id}" title="${escapeHtml(title)}">${escapeHtml(name)}</button>`).join('')}
      <button class="chip" type="button" data-ask-about title="Name a section to be asked about">Ask me about…</button></div>
    <form class="composer" data-form>
      <div class="attached" data-attached hidden></div>
      <button class="attach" type="button" data-attach aria-label="Attach an image" title="Attach an image" hidden>+</button>
      <input type="file" data-file multiple hidden>
      <textarea data-input rows="1"></textarea>
      <button type="submit" data-send>Send</button>
    </form>
    <div class="composer-foot">
      <label class="chat-model">Model <select data-chat-model>${tiers}</select></label>
    </div>`;
}

export function renderProgress(topics, tutor, href) {
  return topics.filter(t => t.sections.length).map(t => {
    const rows = skillRows(tutor, t.sections);
    return `<h4>${escapeHtml(t.title)}</h4>${renderMeter(rows)}
      <ul class="map">${rows.map(r => `<li><a href="${escapeHtml(href(r.ref))}">${escapeHtml(r.title)}</a>${renderLevel(r)}
        <span>${escapeHtml(r.note || r.text)}</span></li>`).join('')}</ul>`;
  }).join('');
}
