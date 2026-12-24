"""What the pages of a bundle share: the topics' outlines (for levels) and pack.json (for the chat).

build.mjs --pack writes a topic.json beside each topic page. The outlines go into every page, so the
hub and the sidebar can show levels at once; pack.json holds the sections, the code notes' functions
and prose, and the source texts, and the chat fetches it when it is first used. Code notes have no
levels of their own: each of their sections is credited to an umbrella of the topic they pair.
"""
import json
import os
import re
import subprocess
import sys
from typing import Optional

from registry import course_key, explainers

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "..", "..", "topic-explainer", "assets")
sys.path.insert(0, os.path.join(HERE, "..", "..", "code-explainer", "scripts"))

from codeslice import Slicer  # noqa: E402
from topdf import view_id  # noqa: E402


def item_dir(study: str, item: dict) -> str:
    """The folder a topic page is written and built in."""
    return os.path.join(study, item.get("dir", f"explainers/{item['id']}"))


def topics(study: str, reg: dict) -> list:
    """Every built topic's topic.json, in study order: the tutor asks in this order too."""
    paths = [os.path.join(item_dir(study, i), "site", "topic.json") for i in explainers(reg)]
    return [json.load(open(p, encoding="utf-8")) for p in paths if os.path.exists(p)]


def page_block(study: str, reg: dict, page: str) -> str:
    """The tags that give one bundle page its levels and the chat; empty for a pack with no topics."""
    outlines = [t["outline"] for t in topics(study, reg)]
    if not outlines:
        return ""
    notes = note_sections(study, reg)
    with_code = {s["umbrella"] for found in notes.values() for s in found if not s["path"].endswith(".md")}
    for section in (s for o in outlines for s in o["sections"]):
        section["code"] = section["ref"] in with_code
    data = {"key": course_key(reg), "title": reg.get("course", ""), "page": page, "topics": outlines}
    if page in notes:   # where "Quiz me" starts: on the umbrella of the section in view, else in the paired topic
        data["pairs"] = next(i.get("pairs") for i in reg["items"] if i["id"] == page)
        data["views"] = {s["view"]: s["umbrella"] for s in notes[page] if s["umbrella"]}
    embedded = json.dumps(data).replace("</", "<\\/")
    return (f'<link rel="stylesheet" href="study.css"><script>window.PACK={embedded}</script>'
            '<script src="study.js" defer></script>')


PROSE = {".md", ".txt"}   # notes sections that hold no code of their own
MAX_PROSE = 24000         # characters of one such section; pack.js caps a topic's section at the same


def sliced(path: str) -> dict:
    """{name: whole function} for one annotated source file; what cannot be sliced is left out."""
    name, out = os.path.basename(path), {}
    slicer = Slicer({name: path}, {})
    text = "\n".join(slicer.src[name])
    for fn in slicer.defined(name):
        try:
            code = slicer.fn(fn, name)
        except (SystemExit, ValueError):   # a macro or a prototype that only looks like a definition
            continue
        # The header the notes were written with (real file and line, IDEA) replaces the slicer's own.
        header = re.search(rf"^(?:/\*|//|#) ---- {fn}  \(.*(?:\n(?: \*|//|#).*)*", text, re.M)
        out[fn] = header[0] + "\n" + code.partition("\n")[2] if header else code
    return out


def prose(path: str) -> str:
    """The text of one prose section, up to the cap."""
    text = open(path, encoding="utf-8").read()
    if len(text) > MAX_PROSE:
        print(f"{path}: the tutor gets the first {MAX_PROSE} of its {len(text)} characters; split it to give it the rest")
    return text[:MAX_PROSE]


def note_files(study: str, item: dict, books: dict) -> list:
    """[(title, path)] behind a notes page: the .md and .txt files in its `src` folder when it was built
    outside topdf.py, else the sections of its book."""
    if "src" in item:
        return [("", os.path.join(item["src"], f)) for f in sorted(os.listdir(os.path.join(study, item["src"])))
                if os.path.splitext(f)[1] in PROSE]
    book = books.get(os.path.basename(item.get("html", "")).removesuffix(".html"), {"sections": []})
    return [(title, rel) for title, rel, *_ in book["sections"]]


def linked_umbrella(text: str, topic: str, umbrellas: list) -> Optional[str]:
    """The umbrella a notes file is on: the first one of the paired topic it links to
    (`<topic>.html#<umbrella>`). A file that links to most of them is an overview, on none."""
    refs = [f"{topic}#{id}" for id in re.findall(rf"(?<![\w-]){re.escape(topic)}\.html#([\w-]+)", text)]
    linked = [r for r in refs if r in umbrellas]
    overview = len(set(linked)) > max(2, len(umbrellas) / 2)
    return linked[0] if linked and not overview else None


def note_sections(study: str, reg: dict) -> dict:
    """{notes page id: [{"title", "path", "view", "umbrella"}]}, in page order. The view is the section's
    address on its page. A file with no umbrella of its own takes that of its part, the sections titled
    "<part>: <label>" with it; so a guide's link covers the code beside it."""
    listed = os.path.join(study, "books.json")
    books = json.load(open(listed, encoding="utf-8"))["books"] if os.path.exists(listed) else {}
    books = {pdf.removesuffix(".pdf"): b for pdf, b in books.items()}
    umbrellas = {t["outline"]["id"]: [s["ref"] for s in t["outline"]["sections"]] for t in topics(study, reg)}
    out = {}
    for item in (i for i in reg["items"] if i["kind"] == "notes"):
        topic = item.get("pairs", "")
        found, parts = [], {}
        for n, (title, rel) in enumerate(note_files(study, item, books), 1):
            path = os.path.join(study, rel)
            if not os.path.exists(path):
                continue
            text = open(path, encoding="utf-8").read()
            if not title:
                heading = re.search(r"^# (.+)", text, re.M)
                title = heading[1] if heading else os.path.splitext(os.path.basename(path))[0]
            umbrella = linked_umbrella(text, topic, umbrellas.get(topic, []))
            if umbrella:
                parts.setdefault(title.partition(": ")[0], umbrella)
            found.append({"title": title, "path": path, "view": view_id(n, rel), "umbrella": umbrella})
        for s in found:
            s["umbrella"] = s["umbrella"] or parts.get(s["title"].partition(": ")[0])
        out[item["id"]] = found
    return out


def code_notes(study: str, reg: dict) -> list:
    """What the tutor can read of each code notes page, by name: whole functions and prose sections, and
    `about` each its view on the page and its umbrella."""
    out = []
    items = {i["id"]: i for i in reg["items"]}
    for page, sections in note_sections(study, reg).items():
        texts, about = {}, {}
        for s in sections:
            found = {s["title"]: prose(s["path"])} if os.path.splitext(s["path"])[1] in PROSE else sliced(s["path"])
            texts |= found
            about |= {name: {"view": s["view"], "umbrella": s["umbrella"]} for name in found}
        if texts:
            out.append({"page": page, "title": items[page]["title"], "topic": items[page].get("pairs"), "texts": texts, "about": about})
    return out


def source_texts(study: str, reg: dict) -> list:
    """Every topic's sources, each text once: topics of one pack usually share papers."""
    seen = {}
    for item in explainers(reg):
        path = os.path.join(item_dir(study, item), "sources.json")
        if os.path.exists(path):
            for s in json.load(open(path, encoding="utf-8")):
                seen.setdefault((s["label"], s["text"]), s)
    return list(seen.values())


def write_shared(study: str, reg: dict, out: str) -> list:
    """Write pack.json, study.js and study.css into the bundle; return them as [(name, path, bytes)]."""
    built = topics(study, reg)
    if not built:
        return []
    pack = {"topics": [t["topic"] for t in built], "code": code_notes(study, reg), "sources": source_texts(study, reg)}
    with open(os.path.join(out, "pack.json"), "w", encoding="utf-8") as f:
        json.dump(pack, f, ensure_ascii=False)
    subprocess.run(["node", os.path.join(ASSETS, "build.mjs"), "--shared", out], check=True)
    paths = [os.path.join(out, name) for name in ("pack.json", "study.js", "study.css")]
    return [(os.path.basename(p), p, os.path.getsize(p)) for p in paths]
