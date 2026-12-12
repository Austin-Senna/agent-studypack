"""Render a study pack to PDFs: dark code boxes on white pages, a cover page per section.

Reads <study>/books.json:
  {"books": {"X_cheatsheet.pdf": {"compact": true,
                                   "sections": [["TITLE", "rel/path.c", "one-line desc"], ...]},
             ...}}
compact = 7pt text, tight spacing (cheatsheets); covers are kept either way.
Sources: .md (headings, ```fences```, tables, `code`, **bold**, *italic*, > quotes, ---), .txt (index:
lines like "00  TITLE" or ALL CAPS are headers), anything else = source code.
Writes <study>/pdf/<book> plus <study>/pdf/individual/<file>.pdf. Needs Google Chrome.
Also writes <study>/html/<book>.html and <study>/html/individual/<file>.html: the same content as
self-contained web pages (no print covers), ready to publish as artifacts and link from the hub.

Run: python3 topdf.py <study dir>
"""
import html
import json
import os
import re
import subprocess
import sys
import tempfile

STUDY = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.getcwd()
OUT = os.path.join(STUDY, "pdf")
CHROME = next((p for p in [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"] if os.path.exists(p)),
    "google-chrome")

C = dict(text="#D4D4D4", comment="#6A9955", kw="#569CD6", ctrl="#C586C0",
         type="#4EC9B0", func="#DCDCAA", macro="#4FC1FF", var="#9CDCFE",
         str="#CE9178", num="#B5CEA8", dim="#808080")
CTRL = set("if else elif for while do return break continue goto switch case default try catch except finally raise throw select go defer yield await async match with".split())
KW = set("""int long short unsigned signed char void bool struct static inline const extern
typedef enum union volatile sizeof true false NULL __user __init notrace __sched
func package import type var interface map chan nil def class self None True False lambda pass
public private protected final new this null fn let mut impl pub use mod""".split())
TYPES = set("u8 u16 u32 u64 s64 __u32 pid_t size_t vm_flags_t pgd_t p4d_t pud_t pmd_t pte_t "
            "vm_fault_t phys_addr_t uint64_t uint32_t uint8_t loff_t ssize_t sector_t umode_t time64_t mode_t".split())

TOK = re.compile(r"""
 (?P<lc>//.*|\#(?!\s*(include|define|ifdef|ifndef|endif|if|else|undef)\b).*)
|(?P<bc>/\*)
|(?P<pp>^\s*\#\s*(include|define|ifdef|ifndef|endif|if|else|undef)\b)
|(?P<str>"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])')
|(?P<num>\b(0x[0-9a-fA-F]+|\d+)[uUlL]*\b)
|(?P<id>[A-Za-z_][A-Za-z0-9_]*)
""", re.X)


def span(color, s, extra=""):
    """Wrap escaped text in a colored span."""
    return f'<span style="color:{color}{extra}">{html.escape(s)}</span>'


def hl_code(line, state):
    """Highlight one line of C. state['bc'] = inside a /* */ comment."""
    out, i, prev = [], 0, ""
    while i < len(line):
        if state["bc"]:
            j = line.find("*/", i)
            if j < 0:
                out.append(span(C["comment"], line[i:]))
                return "".join(out)
            out.append(span(C["comment"], line[i:j + 2]))
            i = j + 2
            state["bc"] = False
            continue
        m = TOK.search(line, i)
        if not m:
            out.append(html.escape(line[i:]))
            break
        out.append(html.escape(line[i:m.start()]))
        k, s = m.lastgroup, m.group()
        if k == "lc":
            out.append(span(C["comment"], line[m.start():]))
            return "".join(out)
        if k == "bc":
            state["bc"] = True
            i = m.start()
            continue
        if k == "pp":
            out.append(span(C["ctrl"], s))
        elif k == "str":
            out.append(span(C["str"], s))
        elif k == "num":
            out.append(span(C["num"], s))
        else:
            nxt = line[m.end():].lstrip()[:1]
            if s in CTRL:
                col = C["ctrl"]
            elif s in KW:
                col = C["kw"]
            elif s in TYPES or prev in ("struct", "union", "enum"):
                col = C["type"]
            elif nxt == "(":
                col = C["func"]
            elif s.isupper() and len(s) > 1:
                col = C["macro"]
            else:
                col = C["var"]
            out.append(span(col, s))
            prev = s
        i = m.end()
    return "".join(out)


def inline_md(s):
    """Render `code`, **bold** and *italic* inside a markdown line."""
    parts = re.split(r"(`[^`]+`|\*\*[^*]+\*\*|(?<![\w*])\*[^*\s][^*]*?\*(?![\w*]))", s)
    o = []
    for p in parts:
        if p.startswith("`") and p.endswith("`") and len(p) > 1:
            o.append(span(C["str"], p[1:-1]))
        elif p.startswith("**") and p.endswith("**") and len(p) > 4:
            o.append(f'<b style="color:#FFFFFF">{inline_md(p[2:-2])}</b>')
        elif p.startswith("*") and p.endswith("*") and len(p) > 2:
            o.append(f"<i>{inline_md(p[1:-1])}</i>")
        else:
            o.append(html.escape(p))
    return "".join(o)


def render_md(text):
    """Markdown subset -> list of html lines, tables as ('table', rows) tuples."""
    out, code, state = [], False, {"bc": False}
    for ln in text.split("\n"):
        if ln.startswith("```"):
            code = not code
            state = {"bc": False}
            continue
        if code:
            out.append(hl_code(ln, state))
            continue
        h = re.match(r"(#+)\s+(.*)", ln)
        if h:
            size = {1: "1.35em", 2: "1.15em"}.get(len(h[1]), "1.05em")
            out.append(f'<span style="color:{C["kw"]};font-weight:bold;font-size:{size}">'
                       f'{inline_md(h[2])}</span>')
        elif ln.strip() == "---":
            out.append(span(C["dim"], "─" * 60))
        elif ln.startswith(("|", "> |")):
            row = ln[1:].lstrip() if ln.startswith(">") else ln
            if re.match(r"^\|[\s\-|:]+\|$", row):
                continue
            cells = [inline_md(c.strip()) for c in re.split(r"(?<!\\)\|", row.strip().strip("|"))]
            cells = [c.replace("\\|", "|") for c in cells]
            if out and isinstance(out[-1], tuple):
                out[-1][1].append(cells)
            else:
                out.append(("table", [cells]))
        elif ln.startswith(">"):
            out.append(f'<span style="color:{C["dim"]}">▎</span>' + inline_md(ln[1:].lstrip()))
        else:
            out.append(inline_md(ln))
    return out


def render_code(text, diff=False):
    """C / diff source -> list of html lines."""
    out, state = [], {"bc": False}
    for ln in text.split("\n"):
        if diff and ln.startswith("diff --git"):
            out.append(span(C["kw"], ln, ";font-weight:bold"))
        elif diff and ln.startswith(("---", "+++")):
            out.append(span(C["dim"], ln))
        elif diff and ln.startswith("@@"):
            out.append(span(C["macro"], ln))
        elif diff and ln and ln[0] in "+-" and not state["bc"]:
            cls = "add" if ln[0] == "+" else "del"
            sign = span("#89D185" if cls == "add" else "#F48771", ln[0], ";font-weight:bold")
            out.append(f'<span class="{cls}">{sign}{hl_code(ln[1:], {"bc": False})}</span>')
        else:
            out.append(hl_code(ln, state))
    return out


def render_txt(text):
    """Plain text index: section headers bold blue."""
    return [span(C["kw"], l, ";font-weight:bold") if re.match(r"^(\d\d  |[A-Z][A-Z0-9 ()]+$)", l)
            else span(C["text"], l) for l in text.split("\n")]


def table_html(rows):
    """First row = header."""
    h = "".join(f"<th>{c}</th>" for c in rows[0])
    b = "".join("<tr>" + "".join(f"<td>{c}</td>" for c in r) + "</tr>" for r in rows[1:])
    return f"<table><tr>{h}</tr>{b}</table>"


def assemble(lines):
    """Group html lines into <pre> blocks split by tables."""
    parts, buf = [], []
    for l in lines:
        if isinstance(l, tuple):
            if buf:
                parts.append("<pre>" + "\n".join(buf) + "</pre>")
                buf = []
            parts.append(table_html(l[1]))
        else:
            buf.append(l)
    if buf:
        parts.append("<pre>" + "\n".join(buf) + "</pre>")
    return "".join(parts)


def build(rel):
    """One source file -> html box."""
    text = open(os.path.join(STUDY, rel), encoding="utf-8").read().rstrip("\n")
    if rel.endswith(".md"):
        lines = render_md(text)
    elif rel.endswith(".txt"):
        lines = render_txt(text)
    else:
        lines = render_code(text)
    return "<div class=box>" + assemble(lines) + "</div>"


CSS = """
@page { size: Letter; margin: 0.55in 0.6in; }
html, body { margin: 0; background: #ffffff; }
.box { padding: 22px 26px; background: #1E1E1E; color: #D4D4D4;
  -webkit-box-decoration-break: clone; box-decoration-break: clone;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
pre, table { font-family: Menlo, "Courier New", monospace; font-size: 8.6pt; line-height: 1.55; }
pre { margin: 0; white-space: pre-wrap; word-break: break-word; tab-size: 4; }
table { border-collapse: collapse; margin: 4px 0 10px; color: #D4D4D4; }
th, td { border: 1px solid #3C3C3C; padding: 3px 8px; text-align: left; vertical-align: top; }
th { background: #252526; color: #FFFFFF; }
tr { page-break-inside: avoid; }
.add { background: rgba(78, 160, 80, 0.22); display: inline-block; width: 100%; }
.del { background: rgba(200, 70, 70, 0.22); display: inline-block; width: 100%; }
.cover { height: 9.85in; background: #FFFFFF; display: flex; flex-direction: column;
  justify-content: center; align-items: center; page-break-after: always; }
.cover .t { font-family: Menlo, monospace; font-size: 30pt; color: #1E1E1E; font-weight: bold;
  text-align: center; }
.cover .s { font-family: Menlo, monospace; font-size: 11pt; color: #0451A5; margin-top: 14px; }
.cover .d { font-family: Menlo, monospace; font-size: 9pt; color: #6E6E6E; margin-top: 8px; }
.section { page-break-after: always; }
.section:last-child { page-break-after: auto; }
"""


def cover(title, sub, desc=""):
    """Title page for a section."""
    return (f'<div class=cover><div class=t>{html.escape(title)}</div>'
            f'<div class=s>{html.escape(sub)}</div><div class=d>{html.escape(desc)}</div></div>')


# Compact print for the cheatsheet: smaller font, tighter spacing (covers kept).
COMPACT_CSS = """
@page { margin: 0.35in 0.4in; }
.box { padding: 10px 12px; }
pre, table { font-size: 7pt; line-height: 1.25; }
th, td { padding: 1px 5px; }
.cover { height: 10.25in; }
"""


def render(body, pdf, tmp, compact=False):
    """Print one html body to pdf with headless Chrome."""
    hp = os.path.join(tmp, os.path.basename(pdf) + ".html")
    css = CSS + (COMPACT_CSS if compact else "")
    with open(hp, "w", encoding="utf-8") as f:
        f.write("<!doctype html><meta charset=utf-8><style>" + css + "</style>" + body)
    subprocess.run([CHROME, "--headless", "--disable-gpu", "--no-pdf-header-footer",
                    f"--print-to-pdf={pdf}", "file://" + hp], check=True, capture_output=True)


# Screen version: covers become section headings, page fills the window.
WEB_CSS = """
html, body { background: #1E1E1E; }
body { max-width: 1100px; margin: 0 auto; padding: 16px; }
.cover { height: auto; background: #252526; padding: 28px 16px; margin: 24px 0 0;
  page-break-after: auto; }
.cover .t { color: #FFFFFF; font-size: 24pt; }
.cover .s { color: #4FC1FF; }
.cover .d { color: #9D9D9D; }
pre, table { font-size: 13px; }
@media (max-width: 600px) { body { padding: 0; } .box { padding: 14px 12px; } pre, table { font-size: 12px; } }
"""


def web(body, path, title):
    """Write one html body as a standalone web page."""
    with open(path, "w", encoding="utf-8") as f:
        f.write("<!DOCTYPE html><html lang=en><head><meta charset=utf-8>"
                "<meta name=viewport content='width=device-width,initial-scale=1'>"
                f"<title>{html.escape(title)}</title>"
                f"<meta name='claude:search' content='Study notes: {html.escape(title)}. Annotated "
                "source code in dark code boxes with explanations, traps and check-yourself questions.'>"
                "<style>" + CSS + WEB_CSS + "</style></head><body>" + body + "</body></html>")


def main():
    """Build every book plus one PDF per source file."""
    books = json.load(open(os.path.join(STUDY, "books.json")))["books"]
    os.makedirs(os.path.join(OUT, "individual"), exist_ok=True)
    web_dir = os.path.join(STUDY, "html")
    os.makedirs(os.path.join(web_dir, "individual"), exist_ok=True)
    tmp = tempfile.mkdtemp()
    for book, cfg in books.items():
        secs, compact = cfg["sections"], cfg.get("compact", False)
        body = "".join(f"<div class=section>{cover(t, rel, d)}{build(rel)}</div>" for t, rel, d in secs)
        render(body, os.path.join(OUT, book), tmp, compact)
        stem = os.path.splitext(book)[0]
        web(body, os.path.join(web_dir, stem + ".html"), stem.replace("_", " "))
        print(book)
        for t, rel, d in secs:
            stem = os.path.splitext(rel.replace("/", "_"))[0]
            render(build(rel), os.path.join(OUT, "individual", stem + ".pdf"), tmp, compact)
            web(cover(t, rel, d) + build(rel), os.path.join(web_dir, "individual", stem + ".html"), t.title())


if __name__ == "__main__":
    main()
