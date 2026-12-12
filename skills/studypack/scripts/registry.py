"""The study pack's registry.json: which pages exist, where each lives on disk, and what links to it.

Schema: see hub.py. One rule set for every script, so the hub, the rail, the sources relink and the
bundle can never disagree about a page's address.
"""
import json
import os
import re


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
