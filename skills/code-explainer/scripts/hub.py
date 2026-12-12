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

STUDY = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.getcwd()


def esc(s: str) -> str:
    """Escape text for html."""
    return html.escape(str(s or ""))


def link(url: str, text: str) -> str:
    """A link when published, plain text plus a marker when not."""
    if url:
        return f'<a href="{esc(url)}">{esc(text)}</a>'
    return f'<span>{esc(text)}</span><em class="wip">not published yet</em>'


def row(e: dict, notes: list) -> str:
    """One explainer row, with the code notes paired to it beside the title."""
    side = "".join(f'<span class="pair">code: {link(n.get("url"), n["title"])}</span>' for n in notes)
    return (f'<li><div class="t">{link(e.get("url"), e["title"])}</div>{side}'
            f'<div class="m"><b>{esc(e.get("covers"))}</b> · {esc(e.get("why"))}</div></li>')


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
            f'<li><div class="t">{link(n.get("url"), n["title"])}</div></li>' for n in loose) + "</ul></section>")
    groups = {}
    for m in kind("mock"):
        groups.setdefault(m.get("section", "Mock exams"), []).append(m)
    if groups:
        body = "".join(f'<h3>{esc(g)}</h3><ul>' + "".join(
            f'<li class="mock"><span class="t">{esc(m["title"])}</span>'
            f'<span>{link(m.get("url"), "exam")}</span><span>{link(m.get("solutions_url"), "solutions")}</span></li>'
            for m in ms) + "</ul>" for g, ms in groups.items())
        out.append(f'<section><h2>Mock exams</h2><p class="d">Take it timed, then open the solutions.</p>{body}</section>')
    refs = kind("reference")
    if refs:
        out.append('<section><h2>Reference</h2><ul>' + "".join(
            f'<li><div class="t">{link(r.get("url"), r["title"])}</div><div class="m">{esc(r.get("why"))}</div></li>'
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
    course = esc(reg.get("course", "Course"))
    page = f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{course} study hub</title>
<meta name="claude:search" content="A study hub listing every page compiled for a course: interactive concept explainers grouped by priority, annotated code notes beside the concept each depends on, mock exams with separate solution links, and reference sheets. Like a syllabus index or reading list.">
<link href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400;700&display=swap" rel="stylesheet">
<style>
:root{{color-scheme:light dark;--bg:light-dark(#e7e4df,#171513);--panel:light-dark(#fff,#211e1b);--ink:light-dark(#141210,#eeeae4);--mute:light-dark(#5d5850,#a9a298);--acc:#c8371e;--rule:light-dark(#d3cec6,#3a3530)}}
:root[data-theme=light]{{color-scheme:light}}:root[data-theme=dark]{{color-scheme:dark}}
*{{box-sizing:border-box;min-width:0}}
body{{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 "Schibsted Grotesk",system-ui,sans-serif}}
main{{max-width:1000px;margin:0 auto;padding:40px 20px 64px}}
h1{{font-size:44px;line-height:1.05;margin:0 0 10px}}
.lede{{color:var(--mute);max-width:66ch;margin:0}}
.bar{{height:10px;background:var(--rule);border-radius:5px;overflow:hidden;margin:18px 0 6px}}.bar i{{display:block;height:100%;background:var(--acc);width:{100 * done // max(1, total)}%}}
.count{{font-size:14px;color:var(--mute)}}
section{{background:var(--panel);margin-top:28px;padding:22px 24px;border-radius:6px}}
h2{{font-size:26px;margin:0}}h3{{font-size:18px;margin:16px 0 4px}}.d{{color:var(--mute);margin:4px 0 12px}}
ul{{list-style:none;margin:0;padding:0}}li{{padding:12px 0;border-top:1px solid var(--rule)}}
.t{{font-weight:700;font-size:17px}}a{{color:var(--ink);text-decoration-color:var(--acc);text-underline-offset:3px}}a:hover{{color:var(--acc)}}
.pair{{display:inline-block;font-size:14px;margin:2px 16px 2px 0;color:var(--mute)}}
.wip{{font-weight:400;font-style:normal;font-size:13px;color:var(--mute);margin-left:8px}}
.m{{font-size:14px;color:var(--mute)}}.m b{{color:var(--ink)}}
li.mock{{display:flex;flex-wrap:wrap;gap:6px 24px;align-items:baseline}}li.mock .t{{flex:1 1 200px}}
</style></head><body><main>
<h1>{course} study hub</h1>
<p class="lede">Concept explainers first, with the code notes beside the concept each depends on, then timed mocks. Priority 1 is what the exam visibly tests.</p>
<div class="bar"><i></i></div><div class="count">{done} of {total} pages published</div>
{"".join(sections(reg))}
</main></body></html>"""
    out = os.path.join(STUDY, "explainers", "hub")
    os.makedirs(out, exist_ok=True)
    open(os.path.join(out, "index.html"), "w").write(page)
    print(f"hub: {done}/{total} published -> {out}/index.html")


if __name__ == "__main__":
    main()
