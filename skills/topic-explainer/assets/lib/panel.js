// The chat panel as HTML strings: the frame, and the views that open inside it.
import { QUICK_PROMPTS, MODEL_TIERS } from './ask.js';
import { skillRows } from './tutor.js';
import { escapeHtml, renderProse } from './prose.js';
import { renderLevel, renderTiles } from './levels.js';

const STEERING = [
  ['skip', 'Skip', 'Move on. Nothing is recorded.'],
  ['why', 'Why this question?', 'Which section and claim it serves'],
  ['example', 'Show me an example', 'One worked example, then a re-test'],
  ['tell', 'Just tell me', 'The answer, then a re-test'],
  ['easier', 'Easier', ''],
  ['harder', 'Harder', ''],
];
const SHEETS = [['progress', 'Progress'], ['notes', 'Notes'], ['recall', 'Recall'], ['save', 'Save state']];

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
        <button class="chat-icon" type="button" data-chat-clear title="Clear this conversation. Levels and notes stay.">Clear</button>
        <button class="chat-icon chat-close" type="button" data-chat-close aria-label="Collapse chat">×</button>
      </div>
      ${tutor ? `<nav class="chat-sheets" aria-label="Tutor views">${SHEETS.map(([id, name]) =>
        `<button type="button" data-sheet="${id}" aria-expanded="false">${name}</button>`).join('')}</nav>` : ''}
    </header>
    <p class="chat-about" data-chat-about></p>
    <div class="sheet" data-sheet-body hidden></div>
    <div class="thread" data-thread aria-live="polite"></div>
    <div class="chat-empty" data-empty="tutor">
      <p>The tutor asks one question at a time, about anything in the pack, and sets your levels from your answers.</p>
      <button type="button" class="btn is-primary" data-act="start">Start with this page</button>
    </div>
    <div class="chat-empty" data-empty="ask">
      <p>Ask about anything in the pack or the sources behind it.</p>
      <div class="chips">${QUICK_PROMPTS.map(p => `<button class="chip" type="button" data-quick="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join('')}</div>
    </div>
    <div class="chips steering" data-steering>${STEERING.map(([id, name, title]) =>
      `<button class="chip" type="button" data-act="${id}" title="${escapeHtml(title)}">${escapeHtml(name)}</button>`).join('')}
      <button class="chip" type="button" data-ask-about title="Name a section to be asked about">Ask me about…</button></div>
    <form class="composer" data-form>
      <div class="attached" data-attached hidden></div>
      <button class="attach" type="button" data-attach aria-label="Attach an image" title="Attach an image. You can also paste or drop one." hidden>+</button>
      <input type="file" data-file multiple hidden>
      <textarea data-input rows="1"></textarea>
      <button type="submit" data-send>Send</button>
    </form>
    <div class="composer-foot">
      <label class="chat-model">Model <select data-chat-model>${tiers}</select></label>
      <span>Enter to send · Shift+Tab: model</span>
    </div>
    <p class="chat-saved" data-saved></p>`;
}

export function renderProgress(topics, tutor, href) {
  return topics.filter(t => t.sections.length).map(t => {
    const rows = skillRows(tutor, t.sections);
    return `<h4>${escapeHtml(t.title)}</h4>${renderTiles(rows, { href })}
      <ul class="map">${rows.map(r => `<li><a href="${escapeHtml(href(r.ref))}">${escapeHtml(r.title)}</a>${renderLevel(r)}
        <span>${escapeHtml(r.note || r.text)}</span></li>`).join('')}</ul>`;
  }).join('');
}

export function renderNotes(notes, misconceptions, titleOf) {
  const items = misconceptions.map((m, i) => `<li${m.fixed ? ' class="is-fixed"' : ''}><span><b>${escapeHtml(titleOf(m.node))}</b> ${m.fixed ? 'fixed: ' : ''}${escapeHtml(m.text)}</span>
    <button type="button" class="chat-icon" data-drop-note="${i}" aria-label="Remove">×</button></li>`).join('');
  return `
    <label class="sheet-note" for="tutor-notes">What the tutor knows about you. It reads this with every message; edit it freely.</label>
    <textarea id="tutor-notes" data-notes rows="6">${escapeHtml(notes)}</textarea>
    <h4>Sticking points</h4>
    ${items ? `<ul class="sticking">${items}</ul>` : '<p class="sheet-note">None recorded yet.</p>'}`;
}

// Questions only, for a cold reread; each answer opens on a click.
export function renderRecall(topics, recall) {
  const groups = topics.map(t => [t, recall.filter(r => r.node.startsWith(`${t.id}#`))]).filter(([, list]) => list.length);
  if (!groups.length) return '<p class="sheet-note">Every question the tutor grades is kept here with its model answer, for a cold reread later.</p>';
  return groups.map(([t, list]) => `<h4>${escapeHtml(t.title)}</h4>${list.map(r =>
    `<details class="recall"><summary>${escapeHtml(r.q)}</summary>${renderProse(r.a)}</details>`).join('')}`).join('');
}

export function renderSaveSheet(text) {
  return `
    <p class="sheet-note" data-save-status role="status">Keep this anywhere. It restores here, or in Claude Code after <code>/agent-studypack:socratic-tutor resume from:</code></p>
    <textarea data-save-block readonly rows="10" aria-label="Saved tutor state">${escapeHtml(text)}</textarea>
    <button class="btn" type="button" data-save-copy>Copy</button>
    <h4>Restore</h4>
    <textarea data-restore-block rows="4" aria-label="Paste a saved state" placeholder="Paste a saved state"></textarea>
    <button class="btn" type="button" data-restore>Restore</button>`;
}
