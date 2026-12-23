// The hub's levels: each topic's tiles, and the pack's total.
import { renderTiles } from './lib/levels.js';
import { confirmedCount } from './lib/tutor.js';

export function startHub(app) {
  const paint = () => {
    for (const el of document.querySelectorAll('[data-topic-levels]')) {
      el.innerHTML = renderTiles(app.rows(el.dataset.topicLevels), { href: app.href });
    }
    const all = app.topics.flatMap(t => app.rows(t.id));
    const total = document.querySelector('[data-pack-levels]');
    if (total) {
      total.innerHTML = `<b>${confirmedCount(all)}</b> of ${all.length} sections confirmed <span>by the tutor, at level 4 or 5</span>`;
      total.style.setProperty('--done', `${100 * confirmedCount(all) / Math.max(1, all.length)}%`);
    }
  };
  app.docs.onChange(paint);
  paint();
}
