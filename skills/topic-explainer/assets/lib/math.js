// Typesets the math that lib/prose.js marks (`data-math`, TeX as its text) with KaTeX. It watches the
// page, so sections, the quick check and chat replies are all covered wherever they are drawn. KaTeX
// loads from the CDN the first time math appears; if it cannot, the TeX stays readable as written.
const KATEX = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/';
let katex = null; // a promise once asked for; resolves to null when the CDN is out of reach

function loadKatex() {
  const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${KATEX}katex.min.css` });
  document.head.append(css);
  return import(`${KATEX}katex.mjs`).then(m => m.default, () => null);
}

async function typeset(root) {
  if (!root.querySelector('[data-math]')) return;
  const lib = await (katex ??= loadKatex());
  if (!lib) return;
  for (const el of root.querySelectorAll('[data-math]')) {
    const tex = el.textContent;
    el.removeAttribute('data-math');
    el.title = tex;
    lib.render(tex, el, { displayMode: el.classList.contains('math-display'), throwOnError: false });
  }
}

// One watcher per page. A notes or mock page starts its own (topdf.py), which then also serves the chat.
export function watchMath(root = document.body) {
  if (window.MATH_WATCHED) return;
  window.MATH_WATCHED = true;
  new MutationObserver(() => typeset(root)).observe(root, { childList: true, subtree: true });
  typeset(root);
}
