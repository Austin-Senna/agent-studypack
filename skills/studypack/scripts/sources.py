#!/usr/bin/env python3
"""Course sources: one published page that shows the course's PDFs (slides, handouts, sample exams),
and the relinking that points every study page at it instead of at files on the author's disk.

    python3 sources.py <study> page     # write <study>/sources/index.html from registry["sources"]
    python3 sources.py <study> relink   # rewrite file:// links in every explainer's nodes.json and sources.json,
                                        # and, moving to a bundle, links to the pages' old per-page artifacts

A published page cannot open file:// links, so a source cited as "L05 slides, s.18-19" was a dead
link. Upload the PDFs as assets of one sources artifact (declare `assets`), record each asset url in
registry["sources"]["files"], publish the page, then relink: slide citations open the viewer at that
slide (#L05-18: the platform passes only a plain #name of letters, digits and hyphens), links into the user's code open the matching code-notes page (registry["links"]),
and any other local link loses its url rather than staying dead. Rebuild and republish after.

registry.json:
  "sources": {"url": "<published viewer url>",
              "files": [{"key": "L05" (letters and digits only), "title": "...", "path": "/abs/file.pdf", "asset": "/_blob/..."}]},
  "links":   [{"prefix": "/abs/path/of/hw3", "item": "hw3-notes"}]   # longest prefix wins; "hub" for the hub
"""
import glob
import html
import json
import os
import re
import sys
from urllib.parse import unquote

from look import FONTS_LINK, THEME
from registry import moved_links, resolve

STUDY = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.getcwd()
PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build"

CSS = """
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--sans)}
main{max-width:var(--measure);margin:0 auto;padding:3rem 1.5rem 6rem}
h1{font-size:2.3rem;letter-spacing:-.025em;margin:0 0 .5rem;font-weight:800}
.lede{font-family:var(--serif);font-size:1.15rem;color:var(--ink-soft);margin:0 0 2rem}
nav.files{display:flex;flex-wrap:wrap;gap:.4rem;margin:0 0 2rem}
nav.files a{font-size:.9rem;padding:.35rem .7rem;border:1px solid var(--border);border-radius:999px;color:var(--ink);text-decoration:none}
nav.files a[aria-current]{background:var(--accent);border-color:var(--accent);color:var(--bg)}
#title{font-size:1.4rem;margin:0 0 .25rem}#status{color:var(--ink-soft);font-size:.9rem;margin:0 0 1rem}
#pages canvas{display:block;width:100%;height:auto;margin:0 0 1rem;border:1px solid var(--border);border-radius:8px;background:#fff}
#pages .pn{font-size:.8rem;color:var(--ink-soft);margin:0 0 .3rem}
#pages .hit{outline:3px solid var(--accent);outline-offset:3px}
"""

JS = """
import * as pdfjs from '%(pdfjs)s/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = '%(pdfjs)s/pdf.worker.min.mjs';
const FILES = %(files)s;
const box = document.getElementById('pages'), st = document.getElementById('status'), ttl = document.getElementById('title');
let run = 0;
async function show() {
  const [key, page] = decodeURIComponent(location.hash.slice(1)).split('-');
  const f = FILES.find(x => x.key === key) || FILES[0];
  for (const a of document.querySelectorAll('nav.files a')) a.toggleAttribute('aria-current', a.dataset.key === f.key);
  const me = ++run; box.textContent = ''; ttl.textContent = f.title; st.textContent = 'Loading…';
  try {
    const doc = await pdfjs.getDocument(f.asset).promise;
    const want = Math.min(Math.max(1, parseInt(page) || 1), doc.numPages);
    st.textContent = doc.numPages + ' pages' + (page ? ', showing from ' + want : '');
    // Lay out every page at its size first, jump to the cited one, draw it, then draw the rest.
    const first = (await doc.getPage(1)).getViewport({ scale: 2 }), slots = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const c = document.createElement('canvas'); c.width = first.width; c.height = first.height;
      const lab = document.createElement('p'); lab.className = 'pn'; lab.textContent = 'Page ' + n;
      box.append(lab, c); slots.push([lab, c]);
    }
    const draw = async (n) => {
      const p = await doc.getPage(n), v = p.getViewport({ scale: 2 }), c = slots[n - 1][1];
      c.width = v.width; c.height = v.height;
      await p.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
    };
    if (page) { slots[want - 1][1].classList.add('hit'); slots[want - 1][0].scrollIntoView({ block: 'start' }); await draw(want); }
    for (let n = 1; n <= doc.numPages && me === run; n++) if (!(page && n === want)) await draw(n);
  } catch (e) { st.textContent = 'Could not load this file: ' + e.message; }
}
addEventListener('hashchange', show); show();
"""


def page(reg: dict) -> str:
    """The viewer page: a chip per file, the chosen file's pages drawn below, #KEY/PAGE deep links."""
    files = reg["sources"]["files"]
    chips = "".join(f'<a href="#{esc(f["key"])}" data-key="{esc(f["key"])}">{esc(f["key"])}</a>' for f in files)
    data = json.dumps([{k: f[k] for k in ("key", "title", "asset")} for f in files]).replace("<", "\\u003c")
    course = esc(reg.get("course", "Course"))
    return (f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width,initial-scale=1"><title>{course} sources</title>'
            f'<meta name="claude:search" content="The course sources behind a set of study pages: lecture slides, '
            f'handouts and sample exams, shown page by page, with links that open a file at a given slide.">'
            f'{FONTS_LINK}<style>{open(THEME, encoding="utf-8").read()}{CSS}</style></head><body><main>'
            f'<h1>{course} sources</h1><p class="lede">The slides and handouts the study pages cite. '
            f'A citation like "s.18" opens here at slide 18.</p><nav class="files">{chips}</nav>'
            f'<h2 id="title"></h2><p id="status"></p><div id="pages"></div></main>'
            f'<script type="module">{JS % {"pdfjs": PDFJS, "files": data}}</script></body></html>')


def esc(s) -> str:
    """Escape text for html."""
    return html.escape(str(s or ""))


def target(url: str, locator: str, reg: dict) -> str:
    """Where a file:// source should point once published; '' when nothing published matches."""
    url, _, frag = url.partition("#")   # file:///…/lect05.pdf#page=18: the fragment is not part of the path
    path = unquote(url[len("file://"):]).rstrip("/")
    for f in reg.get("sources", {}).get("files", []):
        if os.path.abspath(f["path"]) == path:
            m = re.search(r"\b(?:s|p|slides?|pages?)\.?\s*(\d+)", locator or "") or re.fullmatch(r"page=(\d+)", frag)
            return f'{reg["sources"]["url"]}#{f["key"]}' + (f"-{m.group(1)}" if m else "")
    items = {i["id"]: i for i in reg["items"]}
    best = max((l for l in reg.get("links", []) if path.startswith(l["prefix"].rstrip("/"))),
               key=lambda l: len(l["prefix"]), default=None)
    if not best:
        return ""
    return reg.get("hub", {}).get("url", "") if best["item"] == "hub" else items.get(best["item"], {}).get("url", "")


def moved(url: str, links: dict) -> str:
    """The bundle address of a link to a page's old artifact, keeping its #slide; '' when not one."""
    base, _, frag = url.partition("#")
    return links[base] + (f"#{frag}" if frag else "") if base in links else ""


def relink(reg: dict, links: dict) -> None:
    """Rewrite every file:// link in the explainers' nodes.json, and every link to a page's old
    per-page artifact (`links`, from registry.moved_links); report what changed and what was dropped."""
    for path in sorted(glob.glob(os.path.join(STUDY, "explainers", "*", "nodes.json"))):
        doc = json.load(open(path, encoding="utf-8"))
        fixed = dropped = 0
        refs = list(doc["meta"].get("sources", [])) + [s for n in doc["nodes"] for s in n.get("sources", [])]
        refs += [f for n in doc["nodes"] for f in n.get("figures", [])]
        for s in refs:
            url = s.get("url", "")
            if not url.startswith("file://"):
                if moved(url, links):
                    s["url"], fixed = moved(url, links), fixed + 1
                continue
            new = target(url, s.get("locator", ""), reg)
            if new:
                s["url"], fixed = new, fixed + 1
            else:
                s.pop("url")
                dropped += 1
        # Inline citations in prose: [L03 s.25](file://...) -> viewer link, or plain text if unmatched;
        # a link to an old per-page artifact -> its bundle page; any other web link stays.
        def inline(m):
            nonlocal fixed, dropped
            if not m.group(2).startswith("file://"):
                new = moved(m.group(2), links)
                fixed += bool(new)
                return f"[{m.group(1)}]({new})" if new else m.group(0)
            new = target(m.group(2), m.group(1), reg)
            fixed, dropped = fixed + bool(new), dropped + (not new)
            return f"[{m.group(1)}]({new})" if new else m.group(1)

        def walk(v):
            if isinstance(v, str):
                return re.sub(r"\[([^\]]+)\]\(((?:file|https?)://[^)\s]+)\)", inline, v)
            if isinstance(v, list):
                return [walk(x) for x in v]
            if isinstance(v, dict):
                return {k: walk(x) for k, x in v.items()}
            return v
        doc["nodes"] = walk(doc["nodes"])
        if fixed or dropped:
            json.dump(doc, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
        side = os.path.join(os.path.dirname(path), "sources.json")   # the chat's corpus cites these urls too
        if os.path.exists(side):
            srcs = json.load(open(side, encoding="utf-8"))
            for src in srcs:
                if src.get("url", "").startswith("file://"):
                    src["url"] = target(src["url"], "", reg)
                    fixed += 1
                elif moved(src.get("url", ""), links):
                    src["url"] = moved(src["url"], links)
                    fixed += 1
            json.dump(srcs, open(side, "w", encoding="utf-8"), ensure_ascii=False)
        print(f"{os.path.basename(os.path.dirname(path))}: {fixed} relinked, {dropped} local links removed")


def main() -> None:
    """Dispatch on the mode argument."""
    raw = json.load(open(os.path.join(STUDY, "registry.json"), encoding="utf-8"))
    reg = resolve(raw, STUDY)
    mode = sys.argv[2] if len(sys.argv) > 2 else "page"
    if mode == "page":
        out = os.path.join(STUDY, "sources", "index.html")
        os.makedirs(os.path.dirname(out), exist_ok=True)
        open(out, "w", encoding="utf-8").write(page(reg))
        print(f"sources page -> {out}")
    elif mode == "relink":
        relink(reg, moved_links(raw, reg))
    else:
        raise SystemExit("mode is page or relink")


if __name__ == "__main__":
    main()
