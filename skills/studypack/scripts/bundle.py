#!/usr/bin/env python3
"""Assemble a study pack into one folder that publishes as ONE artifact: the hub as index.html and
every other page beside it, so a course costs one artifact, not one per page.

    python3 bundle.py <study>          -> <study>/bundle/

Run after hub.py and nav.py (pack.py does). Every page is self-contained (explainers inline their
figures), so the bundle is flat: index.html (hub), sources.html (viewer), <id>.html for explainers,
notes and references, <id>.html and <id>-solutions.html for mocks. Beside them go the files every
page shares: study.js and study.css (levels and the chat) and pack.json (what the chat reads). Links between pages are those
bare file names (registry.resolve), so they work from the folder on disk and inside the artifact alike.

Then publish the folder with publish_files: every file as `as: <name>`, `mode: "replace"` on a
republish so dropped pages go away, slug and base_version from registry["bundle"]. Declare the
artifact's capabilities once: `{"sample": {"images": true}, "db": {}, "user": {}}` (the tutor, and each
reader's levels kept privately) and, when the pack has course sources, `assets` (the slide PDFs,
uploaded to this same artifact).
"""
import json
import os
import shutil
import sys

from packdata import write_shared
from registry import bundle_name, bundled, check_names, pages

# publish_files limits for one call (see its tool description).
MAX_FILES, MAX_FILE, MAX_CALL = 256, 32 << 20, 64 << 20


def assemble(study: str, reg: dict) -> list:
    """Copy every built page into <study>/bundle/ under its bundle name; return [(name, path, bytes)]."""
    out = os.path.join(study, "bundle")
    if os.path.isdir(out):
        shutil.rmtree(out)   # generated output only: a page dropped from the registry must not linger
    os.makedirs(out)
    files = []
    for key, rel in pages(reg):
        src = os.path.join(study, rel)
        if not os.path.exists(src):
            print(f"not built yet, left out: {rel}")
            continue
        dest = os.path.join(out, bundle_name(key))
        shutil.copyfile(src, dest)
        files.append((bundle_name(key), dest, os.path.getsize(dest)))
    return files


def calls(files: list) -> list:
    """Split the files into publish_files calls that each fit the per-call limits."""
    batches, cur, size = [], [], 0
    for f in files:
        if cur and (len(cur) == MAX_FILES or size + f[2] > MAX_CALL):
            batches.append(cur)
            cur, size = [], 0
        cur.append(f)
        size += f[2]
    return batches + ([cur] if cur else [])


def main() -> None:
    """Assemble the bundle and print how to publish it."""
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    study = os.path.abspath(sys.argv[1])
    reg = json.load(open(os.path.join(study, "registry.json"), encoding="utf-8"))
    if not bundled(reg):
        raise SystemExit('registry has "publish": "pages": this pack publishes one artifact per page')
    check_names(reg)
    files = assemble(study, reg)
    if not any(n == "index.html" for n, _, _ in files):
        raise SystemExit("no hub page: run hub.py first")
    n_pages = len(files)
    files += write_shared(study, reg, os.path.join(study, "bundle"))
    big = [n for n, _, b in files if b > MAX_FILE]
    if big:
        raise SystemExit(f"over 32 MiB, cannot publish: {big}")
    total = sum(b for _, _, b in files)
    print(f"bundle: {n_pages} pages, {total / 2**20:.1f} MiB -> {os.path.join(study, 'bundle')}")
    print(f"open locally: file://{os.path.join(study, 'bundle', 'index.html')}")
    b = reg.get("bundle", {})
    where = f"slug {b['slug']}" if b.get("slug") else 'new artifact (record slug, url, version under registry["bundle"])'
    print(f"publish: {where}")
    for i, batch in enumerate(calls(files), 1):
        mode = '"replace"' if i == 1 and b.get("slug") else "patch" if i > 1 else "(create)"
        print(f"  publish_files call {i} ({mode}):")
        print("  " + json.dumps([{"as": n, "path": p} for n, p, _ in batch]))


if __name__ == "__main__":
    main()
