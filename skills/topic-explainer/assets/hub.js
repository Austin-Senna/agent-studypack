// The hub's levels: each topic's sections and bar, and the pack's bar.
import { renderTopicLevels, renderTopicRows, renderMeter } from './lib/levels.js';

export function startHub(app) {
  const pack = document.querySelector('[data-pack-levels]');
  if (!pack) return;
  const paint = () => {
    pack.innerHTML = renderMeter(app.topics.flatMap(t => app.rows(t.id)));
    const own = app.rows('own');
    for (const el of document.querySelectorAll('[data-own]')) el.hidden = !own.length;
    for (const el of document.querySelectorAll('[data-own-rows]')) el.innerHTML = renderTopicRows(own, app.href);
    for (const el of document.querySelectorAll('[data-topic-levels]')) {
      const rows = app.rows(el.dataset.topicLevels);
      el.querySelector('summary').innerHTML = renderTopicLevels(rows, app.href);
      el.querySelector('ul').innerHTML = renderTopicRows(rows, app.href);
    }
  };
  app.docs.onChange(paint);
  document.addEventListener('level-change', ({ detail: { node, from, to } }) => {
    if (to < from) return;
    const topic = `[data-topic-levels="${CSS.escape(node.split('#')[0])}"]`;
    for (const el of document.querySelectorAll(`[data-cell="${CSS.escape(node)}"], ${topic} .meter-bar, [data-pack-levels] .meter-bar`)) el.classList.add('just-up');
  });
  paint();
}
