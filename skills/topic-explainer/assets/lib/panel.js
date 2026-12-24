// The chat panel as HTML strings: the frame, and the progress view that opens inside it.
import { MODEL_TIERS } from './ask.js';
import { skillRows, ownTopic, isOwn } from './tutor.js';
import { escapeHtml, titleLink } from './prose.js';
import { renderLevel, renderMeter } from './levels.js';

const STEERING = [
  ['start', 'Quiz me'], ['skip', 'Skip'], ['why', 'Why this question?'], ['example', 'Show me an example'],
  ['tell', 'Just tell me'], ['easier', 'Easier'], ['harder', 'Harder'],
];

export function renderPanel({ tutor = true, tier = 'default' } = {}) {
  const tiers = MODEL_TIERS.map(t => `<option value="${t.id}"${t.id === tier ? ' selected' : ''}>${escapeHtml(t.label)}</option>`).join('');
  return `
    <div class="chat-resize" data-chat-resize role="separator" aria-orientation="vertical" aria-label="Resize the chat panel" tabindex="0"></div>
    <header class="chat-head">
      ${tutor ? '<button class="chat-icon" type="button" data-act="progress" aria-expanded="false">Progress</button>' : ''}
      <button class="chat-icon" type="button" data-chat-clear title="Clear the conversation">Clear</button>
      <span class="chat-confirm" data-clear-confirm hidden><span data-clear-what></span>
        <button class="chat-icon" type="button" data-clear-yes>Delete</button>
        <button class="chat-icon" type="button" data-clear-no>Cancel</button></span>
      <button class="chat-icon chat-close" type="button" data-chat-close aria-label="Collapse chat">×</button>
    </header>
    <p class="chat-about" data-chat-about></p>
    <div class="sheet" data-sheet-body hidden></div>
    <div class="thread" data-thread aria-live="polite"></div>
    <div class="chat-empty" data-empty>
      ${tutor ? '<button type="button" class="btn is-primary" data-act="start">Quiz me</button>' : ''}
    </div>
    ${tutor ? `<div class="chat-empty" data-offer hidden>
      <button type="button" class="btn is-primary" data-act="accept">Yes</button>
      <button type="button" class="btn" data-act="decline">No</button>
    </div>` : ''}
    <form class="composer" data-form>
      <div class="attached" data-attached hidden></div>
      <button class="attach" type="button" data-attach aria-label="Attach an image" title="Attach an image" hidden>+</button>
      <input type="file" data-file multiple hidden>
      ${tutor ? `<button class="attach" type="button" data-steer popovertarget="steer-menu" aria-label="Steer the tutor" title="Steer the tutor">⋯</button>
      <div class="menu" id="steer-menu" data-menu popover>${STEERING.map(([id, name]) => `<button type="button" data-act="${id}">${name}</button>`).join('')}
        <button type="button" data-ask-about>Ask me about…</button></div>` : ''}
      <textarea data-input rows="1"></textarea>
      <button type="submit" data-send>Send</button>
    </form>
    <div class="composer-foot">
      <label class="chat-model">Model <select data-chat-model>${tiers}</select></label>
    </div>`;
}

export function renderProgress(topics, tutor, href) {
  return [...topics, ownTopic(tutor)].filter(t => t.sections.length).map(t => {
    const rows = skillRows(tutor, t.sections);
    return `<h4>${escapeHtml(t.title)}</h4>${renderMeter(rows)}
      <ul class="map">${rows.map(r => `<li>${isOwn(r.ref) ? `<button type="button" data-quiz-me="${escapeHtml(r.ref)}">${escapeHtml(r.title)}</button>` : titleLink(href(r.ref), r.title)}${renderLevel(r)}
        <span>${escapeHtml(r.note || r.text)}</span></li>`).join('')}</ul>`;
  }).join('');
}
