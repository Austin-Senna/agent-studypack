"""Add a course rail to every page in <study>/registry.json, so each page links back to the hub.

A thin strip on the far left (like a course site's nav); open it for the hub plus folders
(priority tiers, code notes, mock exams, reference) that expand and collapse. The current page is
marked and its folder starts open. On phones it is a button in the bottom-left corner. In a bundle
the levels and the chat ride along (packdata.page_block), so every page has both.

Idempotent: the rail sits between NAV_START and NAV_END markers and is replaced on every run.
Run after hub.py, before publishing:  python3 nav.py <study dir>
"""
import html
import json
import os
import re
import sys

from look import CHECK
from packdata import page_block, topics
from registry import bundled, course_key, pages, resolve

STUDY = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.getcwd()
NAV_START, NAV_END = "<!-- course-rail -->", "<!-- /course-rail -->"

CSS = """
:root{--cr-w:48px}
html{padding-left:var(--cr-w)}
#cr-rail{position:fixed;left:0;top:0;bottom:0;width:var(--cr-w);z-index:70;display:flex;flex-direction:column;
 align-items:center;gap:10px;padding:12px 0;background:var(--surface,#f7f7f5);color:var(--ink,#242424);
 border-right:1px solid var(--border,#e6e6e3);font:14px/1.4 var(--sans,system-ui,sans-serif)}
#cr-rail button{width:38px;height:38px;border:0;border-radius:8px;background:transparent;color:inherit;cursor:pointer;
 display:grid;place-items:center}
#cr-rail button:hover,#cr-rail button:focus-visible{background:var(--border,#e6e6e3);outline:none}
#cr-rail .cr-label{writing-mode:vertical-rl;transform:rotate(180deg);font-size:12px;color:var(--ink-soft,#6b6b6b);
 white-space:nowrap;overflow:hidden;max-height:60vh}
#cr-panel{position:fixed;left:var(--cr-w);top:0;bottom:0;width:min(320px,calc(100vw - var(--cr-w)));z-index:69;
 overflow-y:auto;padding:22px 18px 40px;background:var(--bg,#fff);color:var(--ink,#242424);
 border-right:1px solid var(--border,#e6e6e3);box-shadow:8px 0 32px rgba(0,0,0,.12);
 font:15px/1.45 var(--sans,system-ui,sans-serif);transform:translateX(-110%);transition:transform .18s ease;visibility:hidden}
#cr-panel.open{transform:none;visibility:visible}
#cr-panel .cr-course{font-size:12px;color:var(--ink-soft,#6b6b6b);margin:0 0 8px}
#cr-panel a{color:inherit;text-decoration:none;display:block;padding:7px 10px;border-radius:6px;border-left:3px solid transparent}
#cr-panel a:hover{background:var(--surface,#f7f7f5)}
#cr-panel a.cr-here{font-weight:700;border-left-color:var(--accent,#1d5fd1);color:var(--accent,#1d5fd1);background:var(--accent-soft,#edf2fc)}
#cr-panel .cr-home{font-weight:800;font-size:17px;margin-bottom:10px}
#cr-panel details{margin:2px 0}
#cr-panel summary{cursor:pointer;padding:8px 6px;font-weight:700;border-radius:6px;list-style:none;display:flex;gap:8px}
#cr-panel summary::before{content:"\\25B8";color:var(--ink-soft,#6b6b6b);transition:transform .15s}
#cr-panel details[open]>summary::before{transform:rotate(90deg)}
#cr-panel summary::-webkit-details-marker{display:none}
#cr-panel summary:hover{background:var(--surface,#f7f7f5)}
#cr-panel details>div{padding-left:14px}
#cr-panel .cr-sub{display:flex;gap:4px;padding-left:8px}
#cr-panel .cr-sub a{font-size:13px}
#cr-panel .cr-mock{padding:6px 10px 0;font-size:13px;color:var(--ink-soft,#6b6b6b)}
#cr-done{border:2px solid var(--border,#e6e6e3)!important;border-radius:50%!important;width:34px!important;height:34px!important;color:var(--ink-soft,#6b6b6b)}
#cr-done[hidden]{display:none}
#cr-done[aria-pressed="true"]{background:var(--ok,#1e7a4c)!important;border-color:var(--ok,#1e7a4c)!important;color:var(--bg,#fff)}
#cr-panel a[data-done].cr-ok::after{content:" \\2713";color:var(--ok,#1e7a4c);font-weight:700}
@media (max-width:600px){html{padding-left:0;padding-bottom:60px}
 #cr-rail{flex-direction:row;top:auto;bottom:0;left:0;right:0;width:auto;height:60px;padding:8px 16px;
 border-right:0;border-top:1px solid var(--border,#e6e6e3)}
 #cr-rail .cr-label{display:block;writing-mode:horizontal-tb;transform:none;font-size:.85rem;color:var(--ink-soft,#6b6b6b);
 white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 #cr-rail button{width:44px;height:44px;flex:none}#cr-panel{left:0;bottom:60px;width:min(320px,88vw)}}
@media (prefers-reduced-motion:reduce){#cr-panel{transition:none}}
@media print{#cr-rail,#cr-panel{display:none}html{padding-left:0}}
"""

JS = """
{const b=document.getElementById('cr-toggle'),p=document.getElementById('cr-panel'),t=document.getElementById('cr-done');
const K=id=>'sp-done:'+t.dataset.course+':'+id,get=id=>{try{return localStorage.getItem(K(id))==='1'}catch(e){return false}};
const paint=()=>{const on=get(t.dataset.id);t.setAttribute('aria-pressed',on);t.title=on?'Understood (click to untick)':'Tick when you understand this page';
 for(const l of p.querySelectorAll('a[data-done]'))l.classList.toggle('cr-ok',get(l.dataset.done))};
t.addEventListener('click',()=>{try{localStorage.setItem(K(t.dataset.id),get(t.dataset.id)?'0':'1')}catch(e){}dispatchEvent(new Event('sp-ticks'))});paint();
addEventListener('sp-ticks',paint);addEventListener('storage',paint);
const set=o=>{p.classList.toggle('open',o);b.setAttribute('aria-expanded',o)};
b.addEventListener('click',()=>set(!p.classList.contains('open')));
document.addEventListener('keydown',e=>{if(e.key==='Escape')set(false)});
document.addEventListener('click',e=>{if(p.classList.contains('open')&&!p.contains(e.target)&&!b.contains(e.target))set(false)});
for(const d of p.querySelectorAll('details[data-k]')){let k='cr:'+d.dataset.k;
 try{const v=localStorage.getItem(k);if(v!==null&&!d.querySelector('.cr-here'))d.open=v==='1'}catch(e){}
 d.addEventListener('toggle',()=>{try{localStorage.setItem(k,d.open?'1':'0')}catch(e){}})}}
"""

ICON = ('<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
        'aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>')



def esc(s) -> str:
    """Escape text for html."""
    return html.escape(str(s or ""))


def a(url: str, text: str, here: bool, done: str = "") -> str:
    """One rail link; unpublished pages show as plain text. `done` is the id its tick is stored under."""
    cls = ' class="cr-here" aria-current="page"' if here else ""
    dk = f' data-done="{esc(done)}"' if done else ""
    if not url:
        return f'<a{cls} aria-disabled="true">{esc(text)} (not published)</a>'
    return f'<a href="{esc(url)}"{cls}{dk}>{esc(text)}</a>'


def folder(key: str, title: str, body: str, current: bool) -> str:
    """An expandable folder; open when it holds the current page."""
    return f'<details data-k="{key}"{" open" if current else ""}><summary>{esc(title)}</summary><div>{body}</div></details>'


def rail(reg: dict,
    here: str,
    levelled: set,
) -> str:
    """The rail and its panel for the page `here` ('hub' for the hub). A page in `levelled` shows the
    tutor's levels, so it has no page tick."""
    items = reg["items"]
    kind = lambda k: [i for i in items if i["kind"] == k]
    hub_here = ' cr-here" aria-current="page' if here == "hub" else ""
    parts = [f'<a class="cr-home{hub_here}" href="{esc(reg.get("hub", {}).get("url"))}">Course hub</a>']
    if reg.get("sources", {}).get("url"):
        parts.append(a(reg["sources"]["url"], "Course sources (slides, exams)", here == "sources"))
    for t, (name, _) in sorted(reg["tiers"].items()):
        es = [e for e in kind("explainer") if str(e["tier"]) == t]
        parts.append(folder(f"tier{t}", name, "".join(a(e.get("url"), e["title"], e["id"] == here, "" if e["id"] in levelled else e["id"]) for e in es),
                            any(e["id"] == here for e in es)))
    notes = kind("notes")
    if notes:
        parts.append(folder("notes", "Code notes", "".join(a(n.get("url"), n["title"], n["id"] == here, n["id"]) for n in notes),
                            any(n["id"] == here for n in notes)))
    mocks = kind("mock")
    if mocks:
        body = "".join(f'<div class="cr-mock">{esc(m["title"])}</div><div class="cr-sub">'
                       f'{a(m.get("url"), "exam", here == m["id"], m["id"])}{a(m.get("solutions_url"), "solutions", here == m["id"] + ":sol", m["id"] + ":sol")}</div>'
                       for m in mocks)
        parts.append(folder("mocks", "Mock exams", body, any(here in (m["id"], m["id"] + ":sol") for m in mocks)))
    refs = kind("reference")
    if refs:
        parts.append(folder("refs", "Reference", "".join(a(r.get("url"), r["title"], r["id"] == here, r["id"]) for r in refs),
                            any(r["id"] == here for r in refs)))
    course = esc(reg.get("course", "Course"))
    return (f'{NAV_START}<style>{CSS}</style>'
            f'<nav id="cr-rail" aria-label="Course"><button id="cr-toggle" aria-expanded="false" aria-controls="cr-panel" '
            f'title="Course pages">{ICON}</button>'
            f'<button id="cr-done" aria-pressed="false" data-id="{esc(here)}" data-course="{esc(course_key(reg))}"{" hidden" if here in levelled else ""}>{CHECK}</button>'
            f'<span class="cr-label">{course}</span></nav>'
            f'<div id="cr-panel"><p class="cr-course">{course}</p>{"".join(parts)}</div>'
            f'<script>{JS}</script>{NAV_END}')


def inject(path: str, block: str) -> None:
    """Replace any old rail in the page and put the new one right after <body ...>."""
    s = open(path, encoding="utf-8").read()
    s = re.sub(re.escape(NAV_START) + ".*?" + re.escape(NAV_END), "", s, flags=re.S)
    m = re.search(r"<body[^>]*>", s)
    if not m:
        raise SystemExit(f"no <body> in {path}")
    open(path, "w", encoding="utf-8").write(s[:m.end()] + block + s[m.end():])


def main() -> None:
    """Inject the rail into every page listed in the registry."""
    reg = resolve(json.load(open(os.path.join(STUDY, "registry.json"))), STUDY)
    n = 0
    levelled = {t["outline"]["id"] for t in topics(STUDY, reg)} if bundled(reg) else set()
    for here, rel in pages(reg):
        path = os.path.join(STUDY, rel)
        if os.path.exists(path):
            inject(path, rail(reg, here, levelled) + (NAV_START + page_block(STUDY, reg, here) + NAV_END if levelled else ""))
            n += 1
        else:
            print(f"missing: {rel}")
    print(f"rail added to {n} pages")


if __name__ == "__main__":
    main()
