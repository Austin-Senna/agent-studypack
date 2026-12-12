"""Add a course rail to every page in <study>/registry.json, so each page links back to the hub.

A thin strip on the far left (like a course site's nav); open it for the hub plus folders
(priority tiers, code notes, mock exams, reference) that expand and collapse. The current page is
marked and its folder starts open. On phones it is a button in the bottom-left corner.

Idempotent: the rail sits between NAV_START and NAV_END markers and is replaced on every run.
Run after hub.py, before publishing:  python3 nav.py <study dir>
"""
import html
import json
import os
import re
import sys

STUDY = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.getcwd()
# The shared reading theme (colours, fonts, widths); see research-explainer/assets/theme.css.
THEME = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "research-explainer", "assets", "theme.css")
FONTS_LINK = ("<link rel=preconnect href='https://fonts.googleapis.com'><link rel=preconnect href='https://fonts.gstatic.com' crossorigin>"
         "<link href='https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;1,8..60,400&family=JetBrains+Mono:wght@400;600&display=swap' rel=stylesheet>")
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
#cr-done[aria-pressed="true"]{background:var(--ok,#1e7a4c)!important;border-color:var(--ok,#1e7a4c)!important;color:var(--bg,#fff)}
#cr-panel a[data-done].cr-ok::after{content:" \\2713";color:var(--ok,#1e7a4c);font-weight:700}
@media (max-width:600px){html{padding-left:0}#cr-rail{flex-direction:row}#cr-rail{top:auto;bottom:16px;left:16px;width:auto;padding:0;border:0;
 background:transparent}#cr-rail .cr-label{display:none}#cr-rail button{background:var(--ink,#242424);color:var(--bg,#fff);
 width:44px;height:44px;border-radius:22px}#cr-panel{left:0;width:min(320px,88vw)}}
@media (prefers-reduced-motion:reduce){#cr-panel{transition:none}}
@media print{#cr-rail,#cr-panel{display:none}html{padding-left:0}}
"""

JS = """
{const b=document.getElementById('cr-toggle'),p=document.getElementById('cr-panel'),t=document.getElementById('cr-done');
const K=id=>'sp-done:'+t.dataset.course+':'+id,get=id=>{try{return localStorage.getItem(K(id))==='1'}catch(e){return false}};
const paint=()=>{const on=get(t.dataset.id);t.setAttribute('aria-pressed',on);t.title=on?'Understood (click to untick)':'Tick when you understand this page';
 for(const l of p.querySelectorAll('a[data-done]'))l.classList.toggle('cr-ok',get(l.dataset.done))};
t.addEventListener('click',()=>{try{localStorage.setItem(K(t.dataset.id),get(t.dataset.id)?'0':'1')}catch(e){}paint()});paint();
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


CHECK = ('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" '
         'aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>')


def course_key(reg: dict) -> str:
    """The namespace ticks are stored under, so two courses never share them."""
    return re.sub(r"[^a-z0-9]+", "-", str(reg.get("course", "course")).lower()).strip("-")


def bundled(reg: dict) -> bool:
    """True when the pack publishes as one artifact (the default); "publish": "pages" keeps one per page."""
    return reg.get("publish", "bundle") == "bundle"


def bundle_name(key: str) -> str:
    """A page's file name at the root of the bundle, from its rail key."""
    if key == "hub":
        return "index.html"
    if key == "sources":
        return "sources.html"
    return key[:-len(":sol")] + "-solutions.html" if key.endswith(":sol") else key + ".html"


def resolve(reg: dict, study: str) -> dict:
    """The registry with every link filled in. Bundled: each page's url is its file name in the bundle,
    so links are relative and work both from <study>/bundle/ on disk and inside the one artifact; a page
    not built yet keeps no url. Per-page: the registry's own urls, unchanged."""
    if not bundled(reg):
        return reg
    reg = json.loads(json.dumps(reg))
    items = {i["id"]: i for i in reg["items"]}
    clash = {"index", "sources"} & set(items) or {i for i in items if not re.fullmatch(r"[A-Za-z0-9_-]+", i)}
    if clash:
        raise SystemExit(f"registry ids {sorted(clash)} cannot name bundle files: use letters, digits, - and _ (not index or sources)")
    reg.setdefault("hub", {})["url"] = "index.html"
    if reg.get("sources", {}).get("files"):
        reg["sources"]["url"] = "sources.html"
    for key, rel in pages(reg):
        if key in ("hub", "sources"):
            continue
        item = items[key.removesuffix(":sol")]
        field = "solutions_url" if key.endswith(":sol") else "url"
        if os.path.exists(os.path.join(study, rel)):
            item[field] = bundle_name(key)
        else:
            item.pop(field, None)
    return reg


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


def rail(reg: dict, here: str) -> str:
    """The rail and its panel for the page whose registry id is `here` ('hub' for the hub)."""
    items = reg["items"]
    kind = lambda k: [i for i in items if i["kind"] == k]
    hub_here = ' cr-here" aria-current="page' if here == "hub" else ""
    parts = [f'<a class="cr-home{hub_here}" href="{esc(reg.get("hub", {}).get("url"))}">Course hub</a>']
    if reg.get("sources", {}).get("url"):
        parts.append(a(reg["sources"]["url"], "Course sources (slides, exams)", here == "sources"))
    for t, (name, _) in sorted(reg["tiers"].items()):
        es = [e for e in kind("explainer") if str(e["tier"]) == t]
        parts.append(folder(f"tier{t}", name, "".join(a(e.get("url"), e["title"], e["id"] == here, e["id"]) for e in es),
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
            f'<button id="cr-done" aria-pressed="false" data-id="{esc(here)}" data-course="{esc(course_key(reg))}">{CHECK}</button>'
            f'<span class="cr-label">{course}</span></nav>'
            f'<div id="cr-panel"><p class="cr-course">{course}</p>{"".join(parts)}</div>'
            f'<script>{JS}</script>{NAV_END}')


def pages(reg: dict) -> list:
    """(registry id, local html path) for every page the rail goes on."""
    out = [("hub", "explainers/hub/index.html")] + ([("sources", "sources/index.html")] if reg.get("sources") else [])
    for i in reg["items"]:
        if i["kind"] == "explainer":
            out.append((i["id"], os.path.join(i.get("dir", f"explainers/{i['id']}"), "site", "index.html")))
        elif i["kind"] == "mock":
            out += [(i["id"], i.get("html")), (i["id"] + ":sol", i.get("solutions_html"))]
        else:
            out.append((i["id"], i.get("html")))
    return [(k, p) for k, p in out if p]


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
    for here, rel in pages(reg):
        path = os.path.join(STUDY, rel)
        if os.path.exists(path):
            inject(path, rail(reg, here))
            n += 1
        else:
            print(f"missing: {rel}")
    print(f"rail added to {n} pages")


if __name__ == "__main__":
    main()
