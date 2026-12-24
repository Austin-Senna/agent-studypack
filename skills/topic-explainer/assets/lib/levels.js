// How a level looks, everywhere it is shown: five pips and "3/5". Pure HTML strings.
// The next pip fills halfway when half of what the next level needs is banked, so every right
// answer moves something the reader can see. The fourth pip is ringed: that is the target.
import { LEVEL_NAMES, MAX_LEVEL, TARGET_LEVEL, confirmedCount, targetProgress } from './tutor.js';
import { escapeHtml } from './prose.js';

function pips(level, half) {
  return `<span class="pips" aria-hidden="true">${Array.from({ length: MAX_LEVEL }, (_, i) =>
    `<i${i < level ? ' class="on"' : i === level && half ? ' class="half"' : ''}${i === TARGET_LEVEL - 1 ? ' data-goal' : ''}></i>`).join('')}</span>`;
}

export function renderLevel({ level, half = false }) {
  const confirmed = level >= TARGET_LEVEL;
  const words = `Level ${level} of ${MAX_LEVEL}: ${LEVEL_NAMES[level]}${confirmed ? ', confirmed' : ''}${half ? `, halfway to ${level + 1}` : ''}`;
  return `<span class="lvl${confirmed ? ' is-confirmed' : ''}" data-level="${level}" role="img" aria-label="${words}" title="${words}">`
    + `<span class="lvl-n"><b>${level}</b>/${MAX_LEVEL}</span>${pips(level, half)}</span>`;
}

// The section's own strip: the level, its name, and exactly what raises it.
export function renderLevelStrip(row, { quiz = false } = {}) {
  const confirmed = row.level >= TARGET_LEVEL;
  return `
    <div class="lvl-strip${confirmed ? ' is-confirmed' : ''}" data-strip="${escapeHtml(row.ref)}">
      ${renderLevel(row)}
      <p><b>${confirmed ? 'Confirmed: ' : ''}${escapeHtml(row.name)}</b><span>${escapeHtml(row.text)}</span></p>
      ${quiz ? `<button type="button" class="btn" data-quiz-me="${escapeHtml(row.ref)}">Quiz me on this</button>` : ''}
    </div>`;
}

// Many sections in one bar, full when all are confirmed: green for the confirmed ones, blue for how
// far the others have come.
export function renderMeter(rows) {
  const progress = 100 * targetProgress(rows);
  const confirmed = 100 * confirmedCount(rows) / Math.max(1, rows.length);
  const words = `${Math.round(progress)}% of the way to level ${TARGET_LEVEL} in every section`;
  return `<span class="meter" role="img" aria-label="${words}" title="${words}">`
    + `<i class="is-confirmed" style="width:${confirmed}%"></i><i style="width:${progress - confirmed}%"></i></span>`;
}

// A topic at a glance: one tile per tracked section, filled to its level, in reading order. Unlike
// an average it shows where the gaps are, and it moves from the first answer.
export function renderTiles(rows, { href = (ref) => `#${ref.split('#')[1]}` } = {}) {
  const tiles = rows.map(r => `<a class="tile${r.level >= TARGET_LEVEL ? ' is-confirmed' : ''}" href="${escapeHtml(href(r.ref))}" data-tile="${escapeHtml(r.ref)}"
    style="--fill:${(r.level + (r.half ? .5 : 0)) * 100 / MAX_LEVEL}%" title="${escapeHtml(r.title)}: ${r.level}/${MAX_LEVEL}" aria-label="${escapeHtml(r.title)}: level ${r.level} of ${MAX_LEVEL}"><b>${r.level}</b></a>`).join('');
  return `<div class="tiles">${tiles}</div>${renderMeter(rows)}<p class="tiles-n"><b>${confirmedCount(rows)}</b> of ${rows.length} confirmed</p>`;
}

// The moment a level moves, as a card in the conversation.
export function renderLevelChange({ from, to }, title) {
  const up = to > from;
  const line = !up ? 'A review slipped. It comes back soon.' : to === TARGET_LEVEL ? 'Confirmed' : LEVEL_NAMES[to];
  return `<div class="lvl-card${up ? ' is-up' : ''}${up && to >= TARGET_LEVEL ? ' is-confirmed' : ''}">
    <p class="lvl-card-head">${up ? 'Level up' : 'Level down'}</p>
    <p class="lvl-card-title">${escapeHtml(title)}</p>
    <p class="lvl-card-n"><s>${from}</s> <b>${to}</b>/${MAX_LEVEL} ${pips(to, false)}</p>
    <p class="lvl-card-line">${escapeHtml(line[0].toUpperCase() + line.slice(1))}</p>
  </div>`;
}
