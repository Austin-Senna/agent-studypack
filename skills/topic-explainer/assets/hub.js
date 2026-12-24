// The hub's levels: each topic's tiles, and the pack's total.
import { renderTiles, renderMeter } from './lib/levels.js';
import { confirmedCount } from './lib/tutor.js';

export function startHub(app) {
  const paint = () => {
    for (const el of document.querySelectorAll('[data-topic-levels]')) {
      el.innerHTML = renderTiles(app.rows(el.dataset.topicLevels), { href: app.href });
    }
    const all = app.topics.flatMap(t => app.rows(t.id));
    const total = document.querySelector('[data-pack-levels]');
    if (total) {
      total.innerHTML = `<b>${confirmedCount(all)}</b> of ${all.length} sections confirmed <small>by the tutor, at level 4 or 5</small>${renderMeter(all)}`;
    }
  };
  app.docs.onChange(paint);
  document.addEventListener('level-change', ({ detail: { node, from, to } }) => {
    if (to < from) return;
    const topic = `[data-topic-levels="${CSS.escape(node.split('#')[0])}"]`;
    for (const el of document.querySelectorAll(`${topic} [data-tile="${CSS.escape(node)}"], ${topic} .meter, [data-pack-levels] .meter`)) el.classList.add('just-up');
  });
  paint();
}
