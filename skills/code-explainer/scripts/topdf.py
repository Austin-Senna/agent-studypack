"""Render a study pack to PDFs: dark code boxes on white pages, a cover page per section.

Reads <study>/books.json:
  {"books": {"X_cheatsheet.pdf": {"compact": true, "title": "X cheatsheet",
                                   "sections": [["TITLE", "rel/path.c", "one-line desc"], ...]},
             ...}}
compact = 7pt text, tight spacing (cheatsheets); covers are kept either way.
title = the web page's heading (default: the file name). Neighbouring sections titled
"<part>: <label>" with the same part are listed as one part in the web page's contents.
Sources: .md (headings, ```fences```, tables, `code`, **bold**, *italic*, > quotes, ---), .txt (index:
lines like "00  TITLE" or ALL CAPS are headers), anything else = source code.
Markdown also takes [text](url) and ![caption](file): live links and embedded images on the web pages,
their words in the PDFs. A code comment takes [text](url) too. An image path is relative to its markdown file.
Markdown also takes math as TeX, $...$ in a line and $$...$$ displayed: typeset on the web pages (KaTeX), printed
as its TeX in the PDFs.
Writes <study>/pdf/<book> plus <study>/pdf/individual/<file>.pdf. Needs Google Chrome.
Also writes <study>/html/<book>.html and <study>/html/individual/<file>.html: the same content as
self-contained web pages (no print covers), ready to publish as artifacts and link from the hub.
A book's web page keeps the PDF's one-section-per-cover structure as subpages: a contents sidebar
with one entry per section (like an explainer's tree), one section shown at a time with
previous/next, each at its own #sNN-name link, and every mention of another section's file name
(`bg1_disk_layout.md`) linking to that subpage. Without JavaScript every section shows in order.

Run: python3 topdf.py <study dir> [--web-only]   (--web-only: html pages only, no Chrome, seconds)
"""
import base64
import html
import json
import os
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ElementTree
from itertools import groupby

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
STUDY = os.path.abspath(ARGS[0]) if ARGS else os.getcwd()
WEB_ONLY = "--web-only" in sys.argv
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


LINK = r"!?\[[^\[\]]*\]\((?:[^()\s]|\([^()\s]*\))+\)"   # [text](url) or ![caption](file); the target may hold one (pair)
# Math is TeX: $...$ in a line, $$...$$ displayed. The same rule as the topic pages (prose.js): an
# opening $ is followed by a non-space, a closing one is not followed by a digit, so "$5 and $10" is money.
MATH = r"\$\$[^$]+?\$\$|(?<![\\$\w])\$(?=[^\s$])(?:\\.|[^$\\])+?(?<=[^\s\\])\$(?![\d$])"
INLINE = re.compile(rf"({MATH}|{LINK}|`[^`]+`|\*\*[^*]+\*\*|(?<![\w*])\*[^*\s][^*]*?\*(?![\w*]))")


def link_parts(s):
    """(words, target) of one LINK match."""
    words, _, target = s.lstrip("!")[1:-1].partition("](")
    return words, target


def inline_md(s):
    """Render `code`, **bold** and *italic* inside a markdown line; a link or image prints as its words.
    Math prints as its TeX: the PDFs are line-printed code pages, with nothing to typeset it."""
    parts = INLINE.split(s)
    o = []
    for p in parts:
        if re.fullmatch(MATH, p):
            o.append(span(C["num"], p.strip("$").strip()))
        elif p.startswith("`") and p.endswith("`") and len(p) > 1:
            o.append(span(C["str"], p[1:-1]))
        elif p.startswith("**") and p.endswith("**") and len(p) > 4:
            o.append(f'<b style="color:#FFFFFF">{inline_md(p[2:-2])}</b>')
        elif p.startswith("*") and p.endswith("*") and len(p) > 2:
            o.append(f"<i>{inline_md(p[1:-1])}</i>")
        elif re.fullmatch(LINK, p):
            o.append(inline_md(link_parts(p)[0]))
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
        return "<div class=box>" + comment_links(render_files(text), r"\1") + "</div>"
    return "<div class=box>" + assemble(lines) + "</div>"


# A source-file banner inside a study file: "// ====== pbservice/server.go ======" (also # and /*).
BANNER = re.compile(r"^\s*(?://|#|/\*)\s*={6,}\s*(.+?)\s*={6,}\s*(?:\*/)?\s*$")


def render_files(text, first=None):
    """Code split at file banners: each file is its own block with a name bar, backgrounds alternating.
    `first` names the text before the first banner (web pages label every block; PDFs pass None)."""
    chunks, name, buf = [], None, []
    for ln in text.split("\n"):
        m = BANNER.match(ln)
        if m:
            if buf or name:
                chunks.append((name, buf))
            name, buf = m.group(1), []
        else:
            buf.append(ln)
    chunks.append((name, buf))
    if len(chunks) == 1 and first is None:
        return assemble(render_code(text))
    out = []
    for i, (name, lines) in enumerate(chunks):
        body = assemble(render_code("\n".join(lines).strip("\n")))
        if name is None and first:
            name = first
        if name is None:
            out.append(body)
        else:
            out.append(f'<div class="file f{i % 2}"><div class=fname>{html.escape(name)}</div>{body}</div>')
    return "".join(out)


# [text](url) in a code comment. Only a web address or a page: `ops[i](vcpu)` in a comment is C.
COMMENT = re.compile(rf'<span style="color:{C["comment"]}">.*?</span>')
COMMENT_LINK = re.compile(r"\[([^\[\]]+)\]\((https?://[^\s()]+|[\w./-]+\.html(?:#[\w-]+)?)\)")


def comment_links(code, link):
    """Rendered code with the links in its comments replaced by `link`, a template of text and url."""
    return COMMENT.sub(lambda m: COMMENT_LINK.sub(link, m[0]), code)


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
.file { margin: 16px 0; border: 1px solid #3A3F4B; border-left: 4px solid #569CD6; border-radius: 6px;
  padding: 0 14px 10px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.file.f0 { background: #24282F; }
.file.f1 { background: #2A2633; border-left-color: #C586C0; }
.fname { margin: 0 -14px 10px; padding: 6px 14px; background: rgba(255,255,255,.07); color: #FFFFFF;
  font-family: Menlo, monospace; font-weight: bold; font-size: 10pt; border-bottom: 1px solid #3A3F4B;
  page-break-after: avoid; }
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


# ---- Web pages: the agent-studypack reading theme (topic-explainer/assets/theme.css). ----
# Prose (markdown) becomes real paragraphs in one serif column; code stays in dark blocks that
# break out wider, one block per source file. The PDFs above keep their own print styling.
THEME = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "topic-explainer", "assets", "theme.css")
FONTS = ("<link rel=preconnect href='https://fonts.googleapis.com'><link rel=preconnect href='https://fonts.gstatic.com' crossorigin>"
         "<link href='https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;1,8..60,400&family=JetBrains+Mono:wght@400;600&display=swap' rel=stylesheet>")

WEB_CSS = """
*{box-sizing:border-box;min-width:0}
[data-math]{font-family:var(--mono,ui-monospace,monospace);font-size:.9em;white-space:pre-wrap}
.math-display{display:block;margin:1em 0;text-align:center;overflow-x:auto;overflow-y:hidden}
.math .katex{font-size:1.08em}
:root{--code-wide:68rem}  /* ~130 columns of 13.5px mono: p99 of study-file lines is ~125 */
body{margin:0;background:var(--bg);color:var(--ink)}
main{padding:3.5rem 1.5rem 6rem;display:grid;grid-template-columns:minmax(0,1fr) min(var(--measure),100%) minmax(0,1fr)}
main>*{grid-column:2}
main>.wide{grid-column:1/-1;justify-self:center;width:min(var(--code-wide),100%)}
.sec{margin:4.5rem 0 1.5rem;padding-top:2rem;border-top:1px solid var(--border)}
.sec:first-child{margin-top:0;border-top:0;padding-top:0}
.sec .kicker{font-family:var(--mono);font-size:.8rem;color:var(--ink-soft);margin:0 0 .5rem}
.sec .d{font-family:var(--sans);font-size:1rem;color:var(--ink-soft);margin:0}
div.prose-root :is(h1,h2,h3){margin-top:2.25rem}
.prose-root blockquote{margin:1.5rem 0;padding:.2rem 0 .2rem 1.1rem;border-left:3px solid var(--accent);color:var(--ink-soft);font-style:italic}
.prose-root hr{border:0;text-align:center;margin:2.5rem 0}.prose-root hr::before{content:"\\2022  \\2022  \\2022";color:var(--ink-soft);letter-spacing:.6em}
.prose-root figure{margin:2rem 0;padding:1rem;background:var(--surface);border:1px solid var(--border);border-radius:12px}
.prose-root figure>:is(img,svg){display:block;max-width:100%;height:auto;margin:0 auto}
.prose-root figure>img{background:#fff;border-radius:6px;filter:var(--figure-filter)}
.prose-root figcaption{margin-top:.8rem;font:.9rem/1.45 var(--sans);color:var(--ink-soft)}
main p img{max-width:100%}
.code{background:var(--code-bg);color:var(--code-ink);border-radius:12px;margin:1.75rem 0;overflow:hidden}
.code a{color:inherit}
.code pre,div.prose-root pre{margin:0;padding:.8rem 1.1rem;overflow-x:auto;font:13.5px/1.6 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere;tab-size:4}
div.prose-root pre{background:var(--code-bg);color:var(--code-ink);border-radius:0 0 10px 10px;margin:0 0 1.5rem}
div.prose-root pre:first-child,div.prose-root :not(.pager)+pre{border-radius:10px;margin-top:1.5rem}
.code .file{margin:0;border:0;border-top:1px solid #33363c;border-radius:0;padding:0;border-left:4px solid #569CD6}
.code .file:first-child{border-top:0}
.code .file.f0{background:#1e2127}.code .file.f1{background:#231f2a;border-left-color:#C586C0}
.code .fname{display:flex;align-items:center;gap:1rem;flex-wrap:wrap;margin:0;padding:.55rem 1.1rem;font:600 13px var(--mono);color:#fff;background:rgba(255,255,255,.06);border-bottom:1px solid #33363c}
.code table{font:12.5px/1.5 var(--mono);color:var(--code-ink);border-collapse:collapse;margin:.6rem 1.1rem;width:calc(100% - 2.2rem)}
.code td,.code th{overflow-wrap:anywhere}
.code th,.code td{border:1px solid #3c3c3c;padding:3px 8px;text-align:left;vertical-align:top}
.pager{display:flex;align-items:center;gap:.5rem;padding:.45rem .8rem;background:rgba(255,255,255,.05);border-bottom:1px solid #33363c;font:600 12.5px var(--sans);color:#c9c9c9}
div.prose-root .pager{border-radius:10px 10px 0 0;margin:1.5rem 0 0;background:var(--code-bg)}
.pager button{font:inherit;color:#e8e8e8;background:rgba(255,255,255,.08);border:1px solid #44474e;border-radius:6px;min-width:34px;height:30px;padding:0 .6rem;cursor:pointer}
.pager.in-name{padding:0;background:none;border:0;margin-left:auto;font-weight:600}
.pager.in-name .md{order:-1;margin:0 .5rem 0 0}
.pager button:disabled{opacity:.35;cursor:default}.pager .pc{min-width:7.5rem;text-align:center}.pager .md{margin-left:auto}
.pager button:focus-visible,.code pre:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media (max-width:720px){main{padding:2rem 1rem 4rem}.code pre{font-size:12px;padding:.9rem}}
body.book{display:grid;grid-template-columns:var(--sp-side,17rem) minmax(0,1fr);margin:0}
body.book main{grid-column:2;min-width:0}
.bk-side{position:sticky;top:0;height:100vh;overflow-y:auto;padding:1.6rem 1rem 2rem;border-right:1px solid var(--border);background:var(--surface);font-family:var(--sans)}
.bk-side .bk-title{font-weight:800;font-size:1.05rem;line-height:1.25;margin:0 0 1rem;color:var(--ink)}
.bk-side ol{list-style:none;margin:0;padding:0}
.bk-side li{font-size:.92rem;line-height:1.3}
.bk-side a,.bk-side .bk-part{display:block;margin:0;padding:.4rem .55rem;border-radius:6px;color:var(--ink-soft);text-decoration:none}
.bk-side .bk-part{color:var(--ink);font:650 1em/1.3 var(--sans);letter-spacing:0;padding-top:.7rem}
.bk-side ol ol{margin:0 0 .4rem .85rem;border-left:1px solid var(--border);padding-left:.4rem}
.bk-side a:hover{background:var(--accent-soft);color:var(--ink)}
.bk-side a[aria-current]{background:var(--accent-soft);color:var(--ink);font-weight:650}
.bk-pager{display:flex;gap:1rem;margin:3.5rem 0 0;padding-top:1.25rem;border-top:1px solid var(--border);font-family:var(--sans)}
.bk-pager a{color:var(--accent);text-decoration:none;font-weight:600}.bk-pager .nx{margin-left:auto;text-align:right}
.bk-pager small{display:block;color:var(--ink-soft);font-weight:400}
.views.js .view{display:none}.views.js .view.on{display:block}
.toc-list{list-style:none;padding:0;margin:1.5rem 0}.toc-list li{border-top:1px solid var(--border)}
.toc-list a{display:block;padding:.8rem .2rem;text-decoration:none;color:var(--ink)}.toc-list :is(a b,.bk-part){font-family:var(--sans);font-weight:700}
.toc-list .bk-part{margin:0;padding:.8rem .2rem .2rem}.toc-list ol{list-style:none;margin:0 0 .6rem;padding-left:1.4rem}.toc-list ol li{border:0}.toc-list ol a{padding:.35rem .2rem}.toc-list ol b{font-size:1.05rem;font-weight:600}
.toc-list a span{display:block;color:var(--ink-soft);font-family:var(--sans);font-size:.92rem}
a.xref{text-decoration:none;border-bottom:1px solid var(--accent)}
@media (max-width:860px){body.book{display:block}.bk-side{position:static;height:auto;border-right:0;border-bottom:1px solid var(--border)}}
@media print{.bk-side,.bk-pager{display:none}body.book{display:block}.views .view{display:block}}
"""


# The pager sits in the file-name bar when the block has one, else just above the code.
# Code blocks read in one of two modes, remembered per browser: "pages" (one printed page at a time:
# 60 lines, 80 for compact books, as many as a PDF page holds; with
# < > and "page 2 of 5", so the reader always knows where a long function ends) or "show all".
# A highlighted line never spans a newline (hl_code works line by line), so splitting on \n is safe.
WEB_JS = """
{const PAGE=+document.body.dataset.page||60,K='sp-code-mode';let mode='pages';try{mode=localStorage.getItem(K)||'pages'}catch(e){}
const blocks=[];
for(const pre of document.querySelectorAll('.code pre, div.prose-root pre')){
 const lines=pre.innerHTML.split('\\n');if(lines.length<=PAGE+8)continue;
 const n=Math.ceil(lines.length/PAGE),bar=document.createElement('div');bar.className='pager';
 bar.innerHTML='<button class=pv aria-label="Previous page">\u2039</button><span class=pc></span><button class=nx aria-label="Next page">\u203a</button><button class=md></button>';
 const fn=pre.parentElement.querySelector(':scope>.fname');
 if(fn&&!fn.querySelector('.pager')){bar.classList.add('in-name');fn.append(bar)}else pre.before(bar);const b={pre,lines,n,bar,i:0};blocks.push(b);
 const keep=()=>{if(bar.getBoundingClientRect().top<0)bar.scrollIntoView({block:'start'})};
 bar.querySelector('.pv').onclick=()=>{b.i=Math.max(0,b.i-1);draw(b);keep()};
 bar.querySelector('.nx').onclick=()=>{b.i=Math.min(n-1,b.i+1);draw(b);keep()};
 bar.querySelector('.md').onclick=()=>{mode=mode==='pages'?'all':'pages';try{localStorage.setItem(K,mode)}catch(e){}blocks.forEach(draw);
  keep()};
 pre.addEventListener('keydown',e=>{if(mode!=='pages')return;if(e.key==='ArrowRight')bar.querySelector('.nx').click();if(e.key==='ArrowLeft')bar.querySelector('.pv').click()});
 pre.tabIndex=0;}
function draw(b){const all=mode==='all';
 b.pre.innerHTML=all?b.lines.join('\\n'):b.lines.slice(b.i*PAGE,(b.i+1)*PAGE).join('\\n');
 b.bar.querySelector('.pc').textContent=all?b.lines.length+' lines':'Page '+(b.i+1)+' of '+b.n;
 b.bar.querySelector('.pv').hidden=b.bar.querySelector('.nx').hidden=all;
 b.bar.querySelector('.pv').disabled=b.i===0;b.bar.querySelector('.nx').disabled=b.i===b.n-1;
 b.bar.querySelector('.md').textContent=all?'Show in pages':'Show all';}
blocks.forEach(draw);}
"""


# Typesets [data-math] elements with KaTeX from the CDN and keeps watching, so a pack's chat replies are
# covered too. It claims the page (MATH_WATCHED) before the pack's own script, which then stands down.
MATH_JS = """
{const K='https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/';let lib=null;
async function typeset(){if(!document.querySelector('[data-math]'))return;
 lib??=(document.head.append(Object.assign(document.createElement('link'),{rel:'stylesheet',href:K+'katex.min.css'})),import(K+'katex.mjs').then(m=>m.default,()=>null));
 const k=await lib;if(!k)return;
 for(const el of document.querySelectorAll('[data-math]')){const tex=el.textContent;el.removeAttribute('data-math');el.title=tex;
  k.render(tex,el,{displayMode:el.classList.contains('math-display'),throwOnError:false})}}
if(!window.MATH_WATCHED){window.MATH_WATCHED=true;new MutationObserver(typeset).observe(document.body,{childList:true,subtree:true});typeset()}}
"""


IMAGES = {".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg", ".gif": "gif", ".webp": "webp"}


# An inlined SVG runs with the page's access to the reader's state, so only drawing is let in.
SVG_TAGS = set("svg g defs title desc style path rect circle ellipse line polyline polygon text tspan "
               "marker linearGradient radialGradient stop clipPath mask pattern use symbol".split())


def svg_problem(text):
    """Why this SVG may not be inlined, or None: a tag outside the drawing set, a handler, or a reference out of the file."""
    if re.search(r"<!(DOCTYPE|ENTITY)", text, re.I):
        return "a DOCTYPE or entity"
    try:
        root = ElementTree.fromstring(text[text.index("<svg"):])
    except (ValueError, ElementTree.ParseError):
        return "markup that does not parse"
    for el in root.iter():
        tag = el.tag.split("}")[-1]
        if tag not in SVG_TAGS:
            return f"<{tag}>"
        if tag == "style" and re.search(r"@import|url\(|expression", el.text or "", re.I):
            return "a style that loads something"
        for name, value in el.attrib.items():
            name = name.split("}")[-1].lower()
            if name.startswith("on"):
                return f"the handler {name}"
            if name in ("href", "src") and not value.strip().startswith("#"):
                return f"a link out of the file ({name})"
            if re.search(r"url\(\s*['\"]?(?!#)|javascript:", value, re.I):
                return f"a reference out of the file ({name})"
    return None


def web_image(alt, path):
    """An image inside the page itself: SVG as markup, so it can use the theme's colours, others as data."""
    ext = os.path.splitext(path)[1].lower()
    if not os.path.exists(path) or ext not in {".svg", *IMAGES}:
        raise SystemExit(f"image {path} is missing, or not a local svg, png, jpg, gif or webp file")
    if ext == ".svg":
        text = open(path, encoding="utf-8").read()
        problem = svg_problem(text)
        if problem:
            raise SystemExit(f"image {path} cannot go in the page: it holds {problem}")
        return text[text.index("<svg"):].strip()
    data = base64.b64encode(open(path, "rb").read()).decode()
    return f'<img src="data:image/{IMAGES[ext]};base64,{data}" alt="{html.escape(alt)}">'


def web_link(words, url, folder):
    """A link to the web, an address or another page of the pack; any other target leaves just the words."""
    words = web_inline(words, folder)
    if re.match(r"(?!https?://|mailto:)([a-z][a-z0-9+.-]*:|//)", url, re.I):
        return words
    return f'<a href="{html.escape(url)}">{words}</a>'


def web_math(tex, display, tag):
    """An equation for MATH_JS to typeset: the same markup as the topic pages, so a pack's chat script
    serves both. Until KaTeX has drawn it, the TeX itself shows."""
    return f'<{tag} class="math{" math-display" if display else ""}" data-math>{html.escape(tex.strip())}</{tag}>'


def web_inline(s, folder):
    """`code`, **bold** (accent: key terms), *italic*, links and images for web prose. `folder` is where
    the markdown file is, for its image paths."""
    parts = INLINE.split(s)
    o = []
    for p in parts:
        if re.fullmatch(MATH, p):
            o.append(web_math(p.strip("$"), p.startswith("$$"), "span"))
        elif p.startswith("`") and p.endswith("`") and len(p) > 1:
            o.append(f"<code>{html.escape(p[1:-1])}</code>")
        elif p.startswith("**") and p.endswith("**") and len(p) > 4:
            o.append(f"<strong>{web_inline(p[2:-2], folder)}</strong>")
        elif p.startswith("*") and p.endswith("*") and len(p) > 2:
            o.append(f"<em>{web_inline(p[1:-1], folder)}</em>")
        elif re.fullmatch(LINK, p):
            words, target = link_parts(p)
            o.append(web_image(words, os.path.join(folder, target)) if p[0] == "!" else web_link(words, target, folder))
        else:
            o.append(html.escape(p))
    return "".join(o)


def web_md(text, folder):
    """Markdown -> semantic html: paragraphs, headings, lists, tables, quotes, figures, dark code fences."""
    out, para, lst, tbl, quote = [], [], None, [], []
    code, cbuf, state = False, [], {"bc": False}
    eqn = None   # the lines of a displayed equation opened by a line starting with $$

    def flush():
        nonlocal lst
        if para:
            out.append("<p>" + web_inline(" ".join(para), folder) + "</p>"); para.clear()
        if lst:
            tag, items = lst
            out.append(f"<{tag}>" + "".join(f"<li>{web_inline(i, folder)}</li>" for i in items) + f"</{tag}>"); lst = None
        if tbl:
            h = "".join(f"<th>{web_inline(c, folder)}</th>" for c in tbl[0])
            b = "".join("<tr>" + "".join(f"<td>{web_inline(c, folder)}</td>" for c in r) + "</tr>" for r in tbl[1:])
            out.append(f"<div class=scroll-x><table><thead><tr>{h}</tr></thead><tbody>{b}</tbody></table></div>"); tbl.clear()
        if quote:
            out.append("<blockquote>" + web_inline(" ".join(quote), folder) + "</blockquote>"); quote.clear()

    for ln in text.split("\n"):
        if ln.startswith("```"):
            if code:
                out.append("<pre>" + "\n".join(cbuf) + "</pre>"); cbuf = []
            else:
                flush(); state = {"bc": False}
            code = not code
            continue
        if code:
            cbuf.append(hl_code(ln, state)); continue
        st = ln.strip()
        if eqn is None and st.startswith("$$") and (st.count("$$") == 1 or re.fullmatch(r"\$\$[^$]+\$\$", st)):
            flush(); eqn = []; st = st[2:]
        if eqn is not None:
            done = st.endswith("$$")
            eqn.append(st[:-2] if done else st)
            if done:
                out.append(web_math("\n".join(eqn), True, "div")); eqn = None
            continue
        h = re.match(r"(#{1,6})\s+(.*)", ln)
        if not st:
            flush()
        elif h:
            flush(); n = min(len(h[1]), 3)
            out.append(f"<h{n}>{web_inline(h[2], folder)}</h{n}>")
        elif st == "---":
            flush(); out.append("<hr>")
        elif st.startswith("!") and re.fullmatch(LINK, st):
            flush()
            out.append(f"<figure>{web_inline(st, folder)}<figcaption>{html.escape(link_parts(st)[0])}</figcaption></figure>")
        elif st.startswith("|"):
            if para or lst or quote:
                flush()
            if re.match(r"^\|[\s\-|:]+\|$", st):
                continue
            cells = [c.strip().replace("\\|", "|") for c in re.split(r"(?<!\\)\|", st.strip("|"))]
            tbl.append(cells)
        elif st.startswith(">"):
            if para or lst or tbl:
                flush()
            quote.append(st[1:].strip())
        elif re.match(r"^([-*]|\d+[.)])\s+", st):
            tag = "ol" if st[0].isdigit() else "ul"
            if para or tbl or quote or (lst and lst[0] != tag):
                flush()
            if not lst:
                lst = (tag, [])
            lst[1].append(re.sub(r"^([-*]|\d+[.)])\s+", "", st))
        elif lst and ln.startswith(("  ", "\t")):
            lst[1][-1] += " " + st
        else:
            if lst or tbl or quote:
                flush()
            para.append(st)
    flush()
    if code and cbuf:
        out.append("<pre>" + "\n".join(cbuf) + "</pre>")
    return '<div class=prose-root>' + "".join(out) + "</div>"


def web_section(rel):
    """One source file as web content: prose for markdown, a wide dark code block otherwise."""
    text = open(os.path.join(STUDY, rel), encoding="utf-8").read().rstrip("\n")
    if rel.endswith(".md"):
        return web_md(text, os.path.dirname(os.path.join(STUDY, rel)))
    if rel.endswith(".txt"):
        return "<div class='code wide'>" + assemble(render_txt(text)) + "</div>"
    code = comment_links(render_files(text, os.path.basename(rel)), r'<a href="\2">\1</a>')
    return f"<div class='code wide'>{code}</div>"


def nice(title):
    """An ALL-CAPS book title in sentence case, keeping codes like HW2A or BG2 upper."""
    if not title.isupper():
        return title
    words, first = [], True
    for w in title.split():
        if any(c.isdigit() for c in w):
            words.append(w)
        else:
            words.append(w.capitalize() if first else w.lower())
            first = False
    return " ".join(words)


def web_head(title, rel, desc):
    """Section heading: path kicker, title, one-line description. A markdown file that opens with its
    own '# ' heading keeps that one, so the section never shows two near-identical titles."""
    text = open(os.path.join(STUDY, rel), encoding="utf-8").read().lstrip() if rel.endswith(".md") else ""
    h1 = "" if text.startswith("# ") else f"<h1>{html.escape(nice(title))}</h1>"
    return (f"<header class=sec><p class=kicker>{html.escape(rel)}</p>{h1}"
            f"<p class=d>{html.escape(desc)}</p></header>")


def view_id(n, rel):
    """A section's subpage id: letters, digits and hyphens only, which is all an artifact's hash keeps."""
    stem = re.sub(r"[^a-z0-9]+", "-", os.path.splitext(os.path.basename(rel))[0].lower()).strip("-")
    return f"s{n:02d}-{stem}"


def crosslink(body, secs, ids):
    """Turn every `file` mention of another section of the same book into a link to its subpage."""
    for (t, rel, d), vid in zip(secs, ids):
        for name in {rel, os.path.basename(rel)}:
            body = body.replace(f"<code>{html.escape(name)}</code>",
                                f'<a class=xref href="#{vid}"><code>{html.escape(name)}</code></a>')
    return body


def contents(secs, ids, row):
    """The sections as list items, each `row(label, desc, id)`. Neighbours titled "<part>: <label>" with
    the same part nest under it."""
    titled = [(nice(t), d, vid) for (t, _, d), vid in zip(secs, ids)]
    out = []
    for (part, colon), found in groupby(titled, key=lambda s: s[0].partition(": ")[:2]):
        found = list(found)
        if colon and len(found) > 1:
            rows = "".join(f"<li>{row(t.partition(': ')[2], d, vid)}</li>" for t, d, vid in found)
            out.append(f"<li><p class=bk-part>{html.escape(part)}</p><ol>{rows}</ol></li>")
        else:
            out += [f"<li>{row(*s)}</li>" for s in found]
    return "".join(out)


def book_body(secs, title):
    """Sidebar of sections plus one subpage per section and a contents subpage."""
    ids = [view_id(n, rel) for n, (t, rel, d) in enumerate(secs, 1)]
    side = (f"<nav class=bk-side aria-label=Sections><p class=bk-title>{html.escape(title)}</p><ol>"
            '<li><a href="#contents">Contents</a></li>'
            + contents(secs, ids, lambda label, d, vid: f'<a href="#{vid}">{html.escape(label)}</a>')
            + "</ol></nav>")
    toc = (f'<section class="view" data-v="contents"><header class=sec><h1>{html.escape(title)}</h1>'
           "</header><ol class=toc-list>"
           + contents(secs, ids, lambda label, d, vid: f'<a href="#{vid}"><b>{html.escape(label)}</b><span>{html.escape(d)}</span></a>')
           + "</ol></section>")
    views = []
    for n, ((t, rel, d), vid) in enumerate(zip(secs, ids)):
        prev = (f'<a class=pv href="#{ids[n-1]}">\u2190 Previous<small>{html.escape(nice(secs[n-1][0]))}</small></a>'
                if n else '<a class=pv href="#contents">\u2190 Contents</a>')
        nxt = (f'<a class=nx href="#{ids[n+1]}">Next \u2192<small>{html.escape(nice(secs[n+1][0]))}</small></a>'
               if n + 1 < len(secs) else '<a class=nx href="#contents">Contents \u2192</a>')
        views.append(f'<section class="view" data-v="{vid}">{web_head(t, rel, d)}{web_section(rel)}'
                     f"<nav class=bk-pager>{prev}{nxt}</nav></section>")
    return side, crosslink(f"<div class=views>{toc}{''.join(views)}</div>", secs, ids)


# One subpage at a time, chosen by the #hash (deep links and the back button work); unknown hash ->
# contents. Runs before WEB_JS so code pagers measure visible blocks the same way.
BOOK_JS = """
{const views=[...document.querySelectorAll('.views>.view')],links=[...document.querySelectorAll('.bk-side a')];
document.querySelector('.views').classList.add('js');
function show(){const id=location.hash.slice(1),v=views.find(x=>x.dataset.v===id)||views[0];
 views.forEach(x=>x.classList.toggle('on',x===v));
 links.forEach(a=>a.getAttribute('href')==='#'+v.dataset.v?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
 const t=v.querySelector('h1');document.title=(t?t.textContent+' \u00b7 ':'')+document.body.dataset.book;window.scrollTo(0,0)}
addEventListener('hashchange',show);show();}
"""


def web(secs, path, title, single=False, compact=False):
    """Write sections [(title, rel, desc)] as one standalone themed web page; a book of several
    sections gets a contents sidebar and one subpage per section."""
    theme = open(THEME, encoding="utf-8").read()
    book = len(secs) > 1 and not single
    if book:
        side, body = book_body(secs, title)
        open_body = f"<body class='prose-root book' data-book=\"{html.escape(title)}\" data-page=" + ("80" if compact else "60") + ">" + side
        script = BOOK_JS + WEB_JS + MATH_JS
    else:
        body = "".join((web_head(t, r, d) if not single else "") + web_section(r) for t, r, d in secs)
        open_body = "<body class=prose-root data-page=" + ("80" if compact else "60") + ">"
        script = WEB_JS + MATH_JS
    with open(path, "w", encoding="utf-8") as f:
        f.write("<!DOCTYPE html><html lang=en><head><meta charset=utf-8>"
                "<meta name=viewport content='width=device-width,initial-scale=1'>"
                f"<title>{html.escape(title)}</title>"
                f"<meta name='claude:search' content='Study notes: {html.escape(title)}. A long-form reading page: "
                "explanations in a serif column, annotated source code in dark blocks one per file, traps and check-yourself questions"
                + (", split into subpages with a contents sidebar" if book else "") + ".'>"
                + FONTS + "<style>" + theme + WEB_CSS + "</style></head>" + open_body + "<main>" + body + "</main><script>" + script + "</script></body></html>")


def main():
    """Build every book plus one PDF per source file."""
    books = json.load(open(os.path.join(STUDY, "books.json")))["books"]
    os.makedirs(os.path.join(OUT, "individual"), exist_ok=True)
    web_dir = os.path.join(STUDY, "html")
    os.makedirs(os.path.join(web_dir, "individual"), exist_ok=True)
    tmp = tempfile.mkdtemp()
    for book, cfg in books.items():
        secs, compact = cfg["sections"], cfg.get("compact", False)
        stem = os.path.splitext(book)[0]
        if not WEB_ONLY:
            body = "".join(f"<div class=section>{cover(t, rel, d)}{build(rel)}</div>" for t, rel, d in secs)
            render(body, os.path.join(OUT, book), tmp, compact)
        web(secs, os.path.join(web_dir, stem + ".html"), cfg.get("title", stem.replace("_", " ")), compact=compact)
        print(book)
        for t, rel, d in secs:
            stem = os.path.splitext(rel.replace("/", "_"))[0]
            if not WEB_ONLY:
                render(build(rel), os.path.join(OUT, "individual", stem + ".pdf"), tmp, compact)
            web([(t, rel, d)], os.path.join(web_dir, "individual", stem + ".html"), nice(t), compact=compact)

if __name__ == "__main__":
    main()
