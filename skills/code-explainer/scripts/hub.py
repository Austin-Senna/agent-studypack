"""Render a course hub page from <study>/registry.json: every compiled page in one place.

registry.json:
{
  "course": "Distributed systems",
  "tiers": {"1": ["Priority 1", "why these first"], "2": ["Priority 2", "..."]},
  "items": [
    {"id": "consensus", "kind": "explainer", "tier": 1, "title": "...", "covers": "L05, L06",
     "why": "sample exam Q5-Q8", "url": "https://claude.ai/...", "dir": "explainers/consensus"},
    {"id": "hw3-notes", "kind": "notes", "pairs": "paxos-replicated-log", "title": "HW3 code notes",
     "url": "...", "html": "html/DS_HW3_notes.html", "pdf": "pdf/DS_HW3_notes.pdf"},
    {"id": "coding-1", "kind": "mock", "section": "Coding", "title": "Coding final 1",
     "url": "...", "solutions_url": "...", "src": "exams/coding_final_1.md"},
    {"id": "cheatsheet", "kind": "reference", "title": "Cheatsheet", "url": "...", "pdf": "..."}
  ],
  "hub": {"slug": "...", "url": "..."}
}
kind: explainer (concept page, research-explainer), notes (annotated code, code-explainer; "pairs"
names the explainer it sits beside), mock (exam plus solutions_url), reference (cheatsheet, oral prep).
An item with no url shows as "not published yet". The socratic-tutor skill reads the same file.

Run: python3 hub.py <study dir>   -> <study>/explainers/hub/index.html
"""
import html
import json
import os
import sys

from nav import CHECK, course_key

STUDY = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.getcwd()
# The shared reading theme (colours, fonts, widths); see research-explainer/assets/theme.css.
THEME = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "research-explainer", "assets", "theme.css")
FONTS = ("<link rel=preconnect href='https://fonts.googleapis.com'><link rel=preconnect href='https://fonts.gstatic.com' crossorigin>"
         "<link href='https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;1,8..60,400&family=JetBrains+Mono:wght@400;600&display=swap' rel=stylesheet>")


def esc(s: str) -> str:
    """Escape text for html."""
    return html.escape(str(s or ""))


def link(url: str, text: str) -> str:
    """A link when published, plain text plus a marker when not."""
    if url:
        return f'<a href="{esc(url)}">{esc(text)}</a>'
    return f'<span>{esc(text)}</span><em class="wip">not published yet</em>'


def tick(id: str, label: str) -> str:
    """A tick the reader sets when they understand a page; kept in this browser only."""
    return (f'<button class="tick" data-done="{esc(id)}" aria-pressed="false" '
            f'aria-label="Understood: {esc(label)}" title="Tick when you understand this">{CHECK}</button>')


def row(e: dict, notes: list) -> str:
    """One explainer row, with the code notes paired to it beside the title, each with a tick."""
    side = "".join(f'<span class="pair">{tick(n["id"], n["title"])}code: {link(n.get("url"), n["title"])}</span>' for n in notes)
    return (f'<li>{tick(e["id"], e["title"])}<div><div class="t">{link(e.get("url"), e["title"])}</div>{side}'
            f'<div class="m"><b>{esc(e.get("covers"))}</b> · {esc(e.get("why"))}</div></div></li>')


def sections(reg: dict) -> list:
    """The hub's sections in reading order: tiers, unpaired notes, mocks, reference."""
    items = reg["items"]
    kind = lambda k: [i for i in items if i["kind"] == k]
    notes, out = kind("notes"), []
    for t, (name, desc) in sorted(reg["tiers"].items()):
        rows = "".join(row(e, [n for n in notes if n.get("pairs") == e["id"]])
                       for e in kind("explainer") if str(e["tier"]) == t)
        out.append(f'<section><h2>{esc(name)}</h2><p class="d">{esc(desc)}</p><ul>{rows}</ul></section>')
    loose = [n for n in notes if not n.get("pairs")]
    if loose:
        out.append('<section><h2>Code notes</h2><ul>' + "".join(
            f'<li>{tick(n["id"], n["title"])}<div class="t">{link(n.get("url"), n["title"])}</div></li>' for n in loose) + "</ul></section>")
    groups = {}
    for m in kind("mock"):
        groups.setdefault(m.get("section", "Mock exams"), []).append(m)
    if groups:
        body = "".join(f'<h3>{esc(g)}</h3><ul>' + "".join(
            f'<li>{tick(m["id"], m["title"])}<div class="mock"><span class="t">{esc(m["title"])}</span>'
            f'<span>{link(m.get("url"), "exam")}</span><span>{link(m.get("solutions_url"), "solutions")}</span></div></li>'
            for m in ms) + "</ul>" for g, ms in groups.items())
        out.append(f'<section><h2>Mock exams</h2><p class="d">Take it timed, then open the solutions.</p>{body}</section>')
    refs = kind("reference")
    if refs:
        out.append('<section><h2>Reference</h2><ul>' + "".join(
            f'<li>{tick(r["id"], r["title"])}<div><div class="t">{link(r.get("url"), r["title"])}</div><div class="m">{esc(r.get("why"))}</div></div></li>'
            for r in refs) + "</ul></section>")
    return out


def counts(items: list) -> tuple:
    """(published, total) links, counting a mock's exam and solutions separately."""
    links = [i.get("url") for i in items] + [i.get("solutions_url") for i in items if i["kind"] == "mock"]
    return sum(1 for u in links if u), len(links)


def main() -> None:
    """Write the hub page."""
    reg = json.load(open(os.path.join(STUDY, "registry.json")))
    done, total = counts(reg["items"])
    ticks = sum(1 + sum(1 for n in reg["items"] if n["kind"] == "notes" and n.get("pairs") == i["id"]) if i["kind"] == "explainer"
                else (1 if not (i["kind"] == "notes" and i.get("pairs")) else 0) for i in reg["items"])
    course = esc(reg.get("course", "Course"))
    theme = open(THEME, encoding="utf-8").read()
    page = f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{course} study hub</title>
<meta name="claude:search" content="A study hub listing every page compiled for a course: interactive concept explainers grouped by priority, annotated code notes beside the concept each depends on, mock exams with separate solution links, and reference sheets. Like a syllabus index or reading list.">
{FONTS}
<style>{theme}
*{{box-sizing:border-box;min-width:0}}
body{{margin:0;background:var(--bg);color:var(--ink);font-family:var(--serif)}}
main{{max-width:var(--measure);margin:0 auto;padding:4rem 1.5rem 6rem}}
h1{{font-family:var(--sans);font-size:2.8rem;line-height:1.08;letter-spacing:-.025em;margin:0 0 1rem;font-weight:800}}
.lede{{font-size:1.25rem;line-height:1.6;color:var(--ink-soft);margin:0}}
.bar{{height:6px;background:var(--border);border-radius:3px;overflow:hidden;margin:2rem 0 .5rem}}.bar i{{display:block;height:100%;background:var(--ok);width:0;transition:width .2s}}
.count{{font-family:var(--sans);font-size:.9rem;color:var(--ink-soft)}}
section{{margin-top:3.5rem}}
h2{{font-family:var(--sans);font-size:1.6rem;letter-spacing:-.02em;margin:0 0 .3rem;font-weight:750}}
h3{{font-family:var(--sans);font-size:1.05rem;margin:1.5rem 0 .3rem}}
.d{{color:var(--ink-soft);margin:0 0 1rem;font-size:1.05rem}}
ul{{list-style:none;margin:0;padding:0}}li{{padding:1rem 0;border-top:1px solid var(--border);display:grid;grid-template-columns:2.5rem 1fr;align-items:start}}
.tick{{width:26px;height:26px;margin-top:.1rem;border-radius:50%;border:2px solid var(--border);background:transparent;color:transparent;cursor:pointer;display:inline-grid;place-items:center;padding:0;flex:none}}
.tick:hover{{border-color:var(--ok);color:var(--ok)}}
.tick[aria-pressed="true"]{{background:var(--ok);border-color:var(--ok);color:var(--bg)}}
.pair .tick{{width:20px;height:20px;margin:0 .4rem 0 0;vertical-align:-4px}}.pair .tick svg{{width:13px;height:13px}}
.t{{font-family:var(--sans);font-weight:700;font-size:1.1rem;line-height:1.35}}
a{{color:var(--ink);text-decoration:none}}a:hover{{color:var(--accent)}}
.pair{{display:inline-block;font-family:var(--sans);font-size:.9rem;margin:.35rem 1rem 0 0;color:var(--ink-soft)}}
.pair a{{color:var(--accent)}}
.wip{{font-family:var(--sans);font-style:normal;font-size:.8rem;color:var(--ink-soft);margin-left:.5rem}}
.m{{font-size:1rem;color:var(--ink-soft);margin-top:.2rem}}.m b{{color:var(--accent);font-weight:600}}
.mock{{display:flex;flex-wrap:wrap;gap:.4rem 1.5rem;align-items:baseline;font-family:var(--sans)}}.mock .t{{flex:1 1 14rem}}
.mock a{{color:var(--accent)}}
</style></head><body><main>
<h1>{course} study hub</h1>
<p class="lede">Concept explainers first, with the code notes beside the concept each depends on, then timed mocks. Priority 1 is what the exam visibly tests.</p>
<div class="bar"><i></i></div><div class="count"><span id="ticked">0</span> of {ticks} ticked as understood · {done} of {total} pages published</div>
{"".join(sections(reg))}
</main><script>
{{const C={json.dumps(course_key(reg))},K=id=>'sp-done:'+C+':'+id,ts=[...document.querySelectorAll('.tick')];
const get=id=>{{try{{return localStorage.getItem(K(id))==='1'}}catch(e){{return false}}}};
const paint=()=>{{let n=0;for(const t of ts){{const on=get(t.dataset.done);n+=on;t.setAttribute('aria-pressed',on)}}
 document.getElementById('ticked').textContent=n;document.querySelector('.bar i').style.width=(100*n/Math.max(1,ts.length))+'%'}};
for(const t of ts)t.addEventListener('click',()=>{{try{{localStorage.setItem(K(t.dataset.done),get(t.dataset.done)?'0':'1')}}catch(e){{}}paint();dispatchEvent(new Event('sp-ticks'))}});
paint();addEventListener('storage',paint);}}
</script></body></html>"""
    out = os.path.join(STUDY, "explainers", "hub")
    os.makedirs(out, exist_ok=True)
    open(os.path.join(out, "index.html"), "w").write(page)
    print(f"hub: {done}/{total} published -> {out}/index.html")


if __name__ == "__main__":
    main()
