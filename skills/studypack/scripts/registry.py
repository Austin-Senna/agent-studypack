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


RESERVED = {"hub", "index", "sources"}   # the hub's and the sources viewer's own names


def check_names(reg: dict) -> None:
    """Refuse a registry whose pages would land on the same bundle file, so no page silently replaces
    another (a mock `quiz` and an item `quiz-solutions`; an item `hub` and the hub's index.html)."""
    bad = sorted(i["id"] for i in reg["items"] if i["id"] in RESERVED or not re.fullmatch(r"[A-Za-z0-9_-]+", i["id"]))
    if bad:
        raise SystemExit(f"registry ids {bad} cannot name bundle files: use letters, digits, - and _, "
                         f"and not {sorted(RESERVED)}")
    seen = {}   # keyed case-insensitively: on macOS and Windows, quiz.html and Quiz.html are one file
    for key, _ in pages(reg):
        seen.setdefault(bundle_name(key).casefold(), []).append(key)
    clash = {name: keys for name, keys in seen.items() if len(keys) > 1}
    if clash:
        raise SystemExit("pages would share a bundle file: " + "; ".join(f"{n} <- {', '.join(k)}" for n, k in clash.items()))


def moved_links(raw: dict, resolved: dict) -> dict:
    """{old artifact url: bundle file name} for a pack moving from one artifact per page to a bundle.
    Its citations were relinked to those urls once, so they must follow the pages before the old
    artifacts can be deleted."""
    pairs = [(raw.get("hub", {}).get("url"), resolved.get("hub", {}).get("url")),
             (raw.get("sources", {}).get("url"), resolved.get("sources", {}).get("url"))]
    new = {i["id"]: i for i in resolved["items"]}
    for i in raw["items"]:
        for field in ("url", "solutions_url"):
            pairs.append((i.get(field), new.get(i["id"], {}).get(field)))
    return {old.split("#")[0]: dest for old, dest in pairs if old and dest and old.startswith("http") and old != dest}


def resolve(reg: dict, study: str) -> dict:
    """The registry with every link filled in. Bundled: each page's url is its file name in the bundle,
    so links are relative and work both from <study>/bundle/ on disk and inside the one artifact; a page
    not built yet keeps no url. Per-page: the registry's own urls, unchanged."""
    if not bundled(reg):
        return reg
    check_names(reg)
    reg = json.loads(json.dumps(reg))
    items = {i["id"]: i for i in reg["items"]}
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


def explainers(reg: dict) -> list:
    """The topic pages in study order: by `order` in a topic pack, by tier in an exam pack."""
    found = [i for i in reg["items"] if i["kind"] == "explainer"]
    if reg.get("mode") == "topic":
        return sorted(found, key=lambda i: i["order"])
    return sorted(found, key=lambda i: str(i["tier"]))


def topic_groups(reg: dict) -> list:
    """[(key, heading, explainers)] for the hub and the rail: one list of topics, or one per tier."""
    if reg.get("mode") == "topic":
        return [("topics", "Topics", explainers(reg))]
    return [(f"tier{t}", name, [e for e in explainers(reg) if str(e["tier"]) == t]) for t, (name, _) in sorted(reg["tiers"].items())]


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
