#!/usr/bin/env python3
"""Rebuild every page of a study pack in the one order that works, then list what to republish.

    python3 pack.py <study> [--skip-pdf]

Order matters: topdf.py and build.mjs overwrite pages, so the hub and the course rail come last.
  1. topdf.py      PDFs plus web pages for code notes, mocks and references   (--skip-pdf: web pages only)
  2. sources.py    the course sources viewer, when registry["sources"] exists
  3. build.mjs     every explainer in registry (verify.mjs first; a failing one stops the run).
                   Before anything runs, each topic's meta.tutor must match registry["tutor"]
  4. hub.py        the hub page
  5. nav.py        the course rail on every page
  6. bundle.py     every page into <study>/bundle/, published as ONE artifact (the default)
Then it prints the publish_files call(s) for the bundle, or, for a registry with "publish": "pages",
each page's slug and local file. Publishing stays with Claude: it needs the artifact tools and the
live base_version.
"""
import json
import os
import subprocess
import sys

from registry import bundled, explainers

HERE = os.path.dirname(os.path.abspath(__file__))
EXPLAINER = os.path.join(HERE, "..", "..", "topic-explainer", "assets")
TOPDF = os.path.join(HERE, "..", "..", "code-explainer", "scripts", "topdf.py")


def run(cmd: list, label: str) -> None:
    """Run one step; stop the whole rebuild if it fails, so no half-built pack gets published."""
    print(f"== {label}", flush=True)
    r = subprocess.run(cmd)
    if r.returncode:
        raise SystemExit(f"{label} failed (exit {r.returncode}); nothing later was rebuilt")


def tutor_mismatches(reg: dict, study: str) -> list:
    """[(topic id, its depth)] for topics written at another quiz depth than the pack's `tutor`
    (off, light or full; full when absent). The pages share one tutor, so one depth holds for all."""
    want = reg.get("tutor", "full")
    out = []
    for e in explainers(reg):
        nodes = os.path.join(study, e.get("dir", f"explainers/{e['id']}"), "nodes.json")
        if os.path.exists(nodes):
            got = json.load(open(nodes, encoding="utf-8")).get("meta", {}).get("tutor", "full")
            if got != want:
                out.append((e["id"], got))
    return out


def main() -> None:
    """Rebuild the pack under argv[1] and print the publish list."""
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    study = os.path.abspath(sys.argv[1])
    reg = json.load(open(os.path.join(study, "registry.json"), encoding="utf-8"))
    wrong = tutor_mismatches(reg, study)
    if wrong:
        raise SystemExit(f'registry "tutor" is {reg.get("tutor", "full")}, but meta.tutor differs in: '
                         + ", ".join(f"{id} ({depth})" for id, depth in wrong) + "; nothing was rebuilt")
    if os.path.exists(os.path.join(study, "books.json")):
        if "--skip-pdf" in sys.argv:
            run([sys.executable, TOPDF, study, "--web-only"], "topdf (web pages only)")
        else:
            run([sys.executable, TOPDF, study], "topdf (PDF + web pages)")
    if reg.get("sources", {}).get("files"):
        run([sys.executable, os.path.join(HERE, "sources.py"), study, "page"], "sources page")
    for e in (i for i in reg["items"] if i["kind"] == "explainer"):
        d = os.path.join(study, e.get("dir", f"explainers/{e['id']}"))
        nodes, src = os.path.join(d, "nodes.json"), os.path.join(d, "source.txt")
        verify = ["node", os.path.join(EXPLAINER, "verify.mjs"), nodes] + (["--source", src] if os.path.exists(src) else [])
        run(verify, f"verify {e['id']}")
        as_page = ["--pack", e["id"]] if bundled(reg) else []
        run(["node", os.path.join(EXPLAINER, "build.mjs"), nodes, os.path.join(d, "site"), *as_page], f"build {e['id']}")
    run([sys.executable, os.path.join(HERE, "hub.py"), study], "hub")
    run([sys.executable, os.path.join(HERE, "nav.py"), study], "course rail")
    if bundled(reg):
        run([sys.executable, os.path.join(HERE, "bundle.py"), study], "bundle (one artifact)")
        return

    print("\n== republish (slug  file)")
    rows = [(reg.get("hub", {}).get("slug"), "explainers/hub/index.html")]
    if reg.get("sources", {}).get("slug"):
        rows.append((reg["sources"]["slug"], "sources/index.html"))
    for i in reg["items"]:
        if i["kind"] == "explainer":
            rows.append((i.get("slug"), os.path.join(i.get("dir", f"explainers/{i['id']}"), "site", "index.html")))
        elif i["kind"] == "mock":
            rows += [(i.get("slug"), i.get("html")), (i.get("solutions_slug"), i.get("solutions_html"))]
        else:
            rows.append((i.get("slug"), i.get("html")))
    for slug, rel in rows:
        if rel:
            print(f"{slug or '(new: publish, then add slug to registry)'}  {os.path.join(study, rel)}")


if __name__ == "__main__":
    main()
