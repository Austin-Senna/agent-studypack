#!/usr/bin/env python3
"""Inventory a course folder: what sources exist, what each is for, and what is missing.

    python3 scan.py <course folder> [--study <study dir>]

Prints a table and writes <study>/inventory.json (default <folder>/study). With an existing
registry.json it also lists sources not yet used by any page, so a re-run only offers what is new.

Kinds:
  slides     lecture decks (PDF/PPTX, or a name with lecture/slides/Lnn)
  exam       past or sample exams and quizzes, and their solutions or rubrics
  spec       assignment handouts (Assignment*.md, handout, spec, README in an instructions dir)
  code       homework repos or source trees the user wrote (git repo or a src/ with code)
  reading    papers and other PDFs/notes
  other      anything else worth a look (skipped: build output, dependencies, hidden dirs)
Gaps reported: no exams (tiering and mocks then rest on guesses), a code tree without a spec,
slides numbered with holes (L01..L14 missing L07), and no slides at all.
"""
import json
import os
import re
import sys

SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", "build", "dist", "target", "study",
             ".idea", ".vscode", "vendor", "bin", "obj", "pkg"}
CODE_EXT = {".c", ".h", ".cc", ".cpp", ".go", ".rs", ".py", ".java", ".js", ".ts", ".tsx", ".kt", ".scala", ".ml", ".hs"}
DOC_EXT = {".pdf", ".pptx", ".ppt", ".key", ".md", ".txt", ".docx", ".tex", ".html"}
EXAM = re.compile(r"exam|quiz|midterm|final|practice|sample[_ -]?(test|q)|past[_ -]?paper|rubric|solution", re.I)
SLIDES = re.compile(r"lecture|slides?|deck|^l\d{1,2}\b|^\d{1,2}[-_ ]", re.I)
SPEC = re.compile(r"assignment|handout|spec|homework|hw\d|project|lab\d|instructions", re.I)


def kind_of(name: str, rel: str) -> str:
    """Classify one document by its name and path."""
    low, ext = name.lower(), os.path.splitext(name)[1].lower()
    if EXAM.search(low):
        return "exam"
    if ext in {".pptx", ".ppt", ".key"} or (ext == ".pdf" and SLIDES.search(low)):
        return "slides"
    if SPEC.search(low) or "/instructions/" in rel.lower() or "/handout" in rel.lower():
        return "spec"
    if ext in {".pdf", ".tex"}:
        return "reading"
    return "other"


def code_tree(path: str) -> dict:
    """A code root's language mix and size, from a bounded walk."""
    langs, files = {}, 0
    for root, dirs, names in os.walk(path):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS and not d.startswith(".")]
        for n in names:
            ext = os.path.splitext(n)[1].lower()
            if ext in CODE_EXT:
                langs[ext] = langs.get(ext, 0) + 1
                files += 1
        if files > 5000:
            break
    return {"files": files, "languages": sorted(langs, key=langs.get, reverse=True)[:3]}


def scan(folder: str) -> dict:
    """Walk the course folder once; code roots are recorded whole and not descended for documents."""
    docs, code = [], []
    for root, dirs, names in os.walk(folder):
        rel_root = os.path.relpath(root, folder)
        if os.path.isdir(os.path.join(root, ".git")) and root != folder:
            info = code_tree(root)
            if info["files"]:
                code.append({"path": root, **info})
            # Specs and handouts inside a repo still count as documents.
            for sub in ("instructions", "handout", "docs", "spec"):
                d = os.path.join(root, sub)
                if os.path.isdir(d):
                    for n in sorted(os.listdir(d)):
                        if os.path.splitext(n)[1].lower() in DOC_EXT:
                            docs.append({"path": os.path.join(d, n), "kind": "spec"})
            dirs[:] = []
            continue
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and not d.startswith("."))
        for n in sorted(names):
            if os.path.splitext(n)[1].lower() in DOC_EXT and not n.startswith("."):
                rel = os.path.join(rel_root, n)
                docs.append({"path": os.path.join(root, n), "kind": kind_of(n, "/" + rel)})
    return {"folder": folder, "documents": docs, "code": code}


def gaps(inv: dict) -> list:
    """What is missing or suspicious, phrased as questions to put to the user."""
    out, kinds = [], [d["kind"] for d in inv["documents"]]
    if "exam" not in kinds:
        out.append("No past or sample exam found. Priority tiers and mock exams would rest on guesses: "
                   "is there one (course site, Gradescope, a friend's copy)?")
    if "slides" not in kinds:
        out.append("No lecture slides found. Where are the lectures (a URL, a shared drive, another folder)?")
    nums = sorted({int(m.group(1)) for d in inv["documents"] if d["kind"] == "slides"
                   for m in [re.match(r"\D*?(\d{1,2})", os.path.basename(d["path"]))] if m})
    if len(nums) > 2:
        holes = [n for n in range(nums[0], nums[-1] + 1) if n not in nums]
        if holes:
            out.append(f"Slides are numbered {nums[0]}..{nums[-1]} but {', '.join(map(str, holes))} "
                       "is missing. Skipped by the course, or not downloaded?")
    specs = [d["path"] for d in inv["documents"] if d["kind"] == "spec"]
    for c in inv["code"]:
        if not any(s.startswith(c["path"] + os.sep) for s in specs):
            out.append(f"{os.path.basename(c['path'])}: code with no assignment spec beside it. "
                       "The code is the truth, but the spec says what is graded: is there one?")
    return out


def unused(inv: dict, study: str) -> list:
    """Sources no page of an existing pack uses yet (by path), for a re-run."""
    path = os.path.join(study, "registry.json")
    if not os.path.exists(path):
        return []
    reg = json.load(open(path, encoding="utf-8"))
    known = {os.path.abspath(f["path"]) for f in reg.get("sources", {}).get("files", [])}
    known |= {os.path.abspath(l["prefix"]) for l in reg.get("links", [])}
    known |= {os.path.abspath(p) for i in reg.get("items", []) for p in i.get("sources", [])}
    items = [d["path"] for d in inv["documents"]] + [c["path"] for c in inv["code"]]
    return [p for p in items if not any(os.path.abspath(p) == k or os.path.abspath(p).startswith(k + os.sep) for k in known)]


def main() -> None:
    """Scan, print the inventory and gaps, write inventory.json."""
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    folder = os.path.abspath(sys.argv[1])
    study = os.path.abspath(sys.argv[sys.argv.index("--study") + 1]) if "--study" in sys.argv else os.path.join(folder, "study")
    inv = scan(folder)
    inv["gaps"], inv["new_since_last_pack"] = gaps(inv), unused(inv, study)
    os.makedirs(study, exist_ok=True)
    json.dump(inv, open(os.path.join(study, "inventory.json"), "w", encoding="utf-8"), indent=2)
    by = {}
    for d in inv["documents"]:
        by.setdefault(d["kind"], []).append(os.path.relpath(d["path"], folder))
    for k in ("slides", "exam", "spec", "reading", "other"):
        if by.get(k):
            print(f"{k} ({len(by[k])}):")
            for p in by[k][:40]:
                print(f"  {p}")
            if len(by[k]) > 40:
                print(f"  ... {len(by[k]) - 40} more")
    for c in inv["code"]:
        print(f"code: {os.path.relpath(c['path'], folder)}  ({c['files']} files, {' '.join(c['languages'])})")
    for g in inv["gaps"]:
        print(f"GAP: {g}")
    if inv["new_since_last_pack"]:
        print(f"new since the last pack ({len(inv['new_since_last_pack'])}):")
        for p in inv["new_since_last_pack"][:40]:
            print(f"  {os.path.relpath(p, folder)}")
    print(f"-> {os.path.join(study, 'inventory.json')}")


if __name__ == "__main__":
    main()
