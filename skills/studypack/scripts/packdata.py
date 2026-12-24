"""What the pages of a bundle share: the topics' outlines (for levels) and pack.json (for the chat).

build.mjs --pack writes a topic.json beside each topic page. The outlines go into every page, so the
hub and the sidebar can show levels at once; pack.json holds the sections, the code notes' functions
and prose, and the source texts, and the chat fetches it when it is first used.
"""
import json
import os
import re
import subprocess
import sys

from registry import course_key, explainers

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "..", "..", "topic-explainer", "assets")
sys.path.insert(0, os.path.join(HERE, "..", "..", "code-explainer", "scripts"))

from codeslice import Slicer  # noqa: E402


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
    data = {"key": course_key(reg), "title": reg.get("course", ""), "page": page, "topics": outlines}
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


def prose(path: str, title: str) -> dict:
    """{heading: text} for one prose section; without a title, its first # heading or its file name."""
    text = open(path, encoding="utf-8").read()
    heading = re.search(r"^# (.+)", text, re.M)
    name = title or (heading[1] if heading else os.path.splitext(os.path.basename(path))[0])
    if len(text) > MAX_PROSE:
        print(f"{path}: the tutor gets the first {MAX_PROSE} of its {len(text)} characters; split it to give it the rest")
    return {name: text[:MAX_PROSE]}


def note_files(study: str, item: dict, books: dict) -> list:
    """[(title, path)] behind a notes page: the .md and .txt files in its `src` folder when it was built
    outside topdf.py, else the sections of its book."""
    if "src" in item:
        return [("", os.path.join(item["src"], f)) for f in sorted(os.listdir(os.path.join(study, item["src"])))
                if os.path.splitext(f)[1] in PROSE]
    book = books.get(os.path.basename(item.get("html", "")).removesuffix(".html"), {"sections": []})
    return [(title, rel) for title, rel, *_ in book["sections"]]


def code_notes(study: str, reg: dict) -> list:
    """What the tutor can read of each code notes page, by name: whole functions and prose sections."""
    listed = os.path.join(study, "books.json")
    books = json.load(open(listed, encoding="utf-8"))["books"] if os.path.exists(listed) else {}
    books = {pdf.removesuffix(".pdf"): b for pdf, b in books.items()}
    out = []
    for item in (i for i in reg["items"] if i["kind"] == "notes"):
        texts = {}
        for title, rel in note_files(study, item, books):
            path = os.path.join(study, rel)
            if os.path.exists(path):
                texts |= prose(path, title) if os.path.splitext(rel)[1] in PROSE else sliced(path)
        if texts:
            out.append({"page": item["id"], "title": item["title"], "topic": item.get("pairs"), "texts": texts})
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
