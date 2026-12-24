// The small markdown subset sections and chat replies are written in, as HTML strings.
// Where a link may point: the web, or a sibling page of a study-pack bundle (`sources.html#L05-18`,
// `er-model.html`), which resolves inside the same artifact and in the same folder on disk. Anything
// else (a file on the author's disk) is named, never linked: a dead link in a published page is worse
// than none.
export function linkable(url) {
  return /^https?:\/\//.test(url ?? '') || /^[A-Za-z0-9_-]+\.html(#[A-Za-z0-9-]+)?$/.test(url ?? '');
}

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
// A section's title, linked to it; a skill of the reader's own has no page to go to.
export function titleLink(href, title) { return href ? `<a href="${escapeHtml(href)}">${escapeHtml(title)}</a>` : escapeHtml(title); }


// Math is written as TeX: `$...$` inside a line, `$$...$$` for a displayed equation. An opening `$` is
// followed by a non-space and a closing one is not followed by a digit, so "$5 and $10" stays money;
// `\$` is always a plain dollar sign. lib/math.js typesets these elements in the page; until it has,
// or if it cannot load, the reader sees the TeX itself.
export const MATH = /\$\$([^$]+?)\$\$|(?<![\\$\w])\$(?=[^\s$])((?:\\.|[^$\\])+?)(?<=[^\s\\])\$(?![\d$])/g;

// `tex` is already escaped. `tag` is div for an equation that is a block of its own, span inside a line.
export function mathHtml(tex, display = false, tag = 'span') {
  return `<${tag} class="math${display ? ' math-display' : ''}" data-math>${tex}</${tag}>`;
}

// A deliberately tiny markdown subset. Anything else is escaped and shown as written.
// `refOf(url)` gives the page's reference number for a cited source, or null.
export function inline(escaped, refOf = () => null) {
  // Math is set aside first, so the markdown below never reads a `*` or `_` inside TeX as emphasis.
  const math = [];
  return escaped
    .replace(MATH, (_, block, tex) => `\u0000${math.push(mathHtml((block ?? tex).trim(), block != null)) - 1}\u0000`)
    // [text](url): a named source at the claim it supports (rule 6.21). One of the page's own
    // references keeps its words and gains its number; any other linkable url becomes a link; the
    // rest (file://) show their text alone, never the raw markdown.
    .replace(/\[([^\]]+)\]\(([a-z]+:\/\/[^\s)]+|[A-Za-z0-9_-]+\.html(?:#[A-Za-z0-9-]+)?)\)/g, (_, text, url) => {
      const n = refOf(url);
      return n ? `${text}${refMark(n)}` : linkable(url) ? `<a href="${url}">${text}</a>` : text;
    })
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/\\\$/g, '$')
    .replace(/\u0000(\d+)\u0000/g, (_, n) => math[n]);
}

export function refMark(n) {
  return `<button type="button" class="ref" data-ref="${n}" aria-label="Reference ${n}">[${n}]</button>`;
}

// Line-based so the shapes Claude actually writes render: lists straight under a sentence, nested
// lists (by indentation), numbered lists, headings, quotes, pipe tables and fenced code, as well as
// the explainer's own prose. Everything is escaped first; only this subset becomes markup.
export function renderProse(markdown, refOf) {
  const inlined = (text) => inline(escapeHtml(text), refOf);
  const out = [];
  let para = [];
  const lists = []; // open lists, innermost last: { tag, indent, items: [{ text, sub }] }
  const flushPara = () => {
    if (para.length) out.push(`<p>${inlined(para.join('\n'))}</p>`);
    para = [];
  };
  const closeList = () => {
    const l = lists.pop();
    const html = `<${l.tag}>${l.items.map(i => `<li>${inlined(i.text)}${i.sub}</li>`).join('')}</${l.tag}>`;
    if (lists.length) lists.at(-1).items.at(-1).sub += html;
    else out.push(html);
  };
  const flushLists = () => { while (lists.length) closeList(); };
  const flushAll = () => { flushPara(); flushLists(); };

  const lines = String(markdown ?? '').replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flushAll();
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }
    // A displayed equation: `$$ ... $$` alone on a line, or opened and closed by `$$` over several lines.
    const equation = line.match(/^\s*\$\$(.*?)(\$\$)?\s*$/);
    if (equation && (equation[2] || !equation[1].includes('$$'))) {
      flushAll();
      const tex = [equation[1]];
      if (!equation[2]) {
        for (i++; i < lines.length && !/\$\$\s*$/.test(lines[i]); i++) tex.push(lines[i]);
        tex.push((lines[i] ?? '').replace(/\$\$\s*$/, ''));
      }
      out.push(mathHtml(escapeHtml(tex.join('\n').trim()), true, 'div'));
      continue;
    }
    if (!line.trim()) { flushAll(); continue; }

    const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
    if (heading) { flushAll(); out.push(`<h4>${inlined(heading[1])}</h4>`); continue; }

    if (/^\s*>/.test(line)) {
      flushAll();
      const quote = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s*>\s?/, ''));
      i--;
      out.push(`<blockquote>${renderProse(quote.join('\n'), refOf)}</blockquote>`);
      continue;
    }

    // A pipe table needs its |---| separator row, so a stray "|" in prose is left alone.
    if (/^\s*\|/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? '')) {
      flushAll();
      const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map(c => inlined(c.trim()));
      const head = cells(line);
      const body = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) body.push(cells(lines[i]));
      i--;
      // Wrapped so a wide table scrolls inside the column instead of widening the page.
      out.push(`<div class="scroll-x"><table><thead><tr>${head.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${
        body.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }

    const item = line.match(/^(\s*)(?:([-*])|\d+[.)])\s+(.*)$/);
    if (item) {
      flushPara();
      const indent = item[1].replace(/\t/g, '    ').length;
      const tag = item[2] ? 'ul' : 'ol';
      while (lists.length && lists.at(-1).indent > indent) closeList();
      if (lists.length && lists.at(-1).indent === indent && lists.at(-1).tag !== tag) closeList();
      if (!lists.length || lists.at(-1).indent < indent) lists.push({ tag, indent, items: [] });
      lists.at(-1).items.push({ text: item[3], sub: '' });
      continue;
    }
    if (lists.length) { lists.at(-1).items.at(-1).text += ` ${line.trim()}`; continue; } // wrapped item
    para.push(line);
  }
  flushAll();
  return out.join('');
}
