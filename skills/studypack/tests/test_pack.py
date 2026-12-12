"""Registry resolution, the bundle and the hub's links, on a small pack built in a temp dir.

    python3 -m unittest discover -s skills/studypack/tests
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")
sys.path.insert(0, SCRIPTS)

from bundle import assemble, calls  # noqa: E402
from registry import bundle_name, bundled, pages, resolve  # noqa: E402


def registry(**extra) -> dict:
    """A pack with one built explainer, one unbuilt explainer, a mock and a reference sheet."""
    return {
        "course": "Test course",
        "tiers": {"1": ["Priority 1", "tested"]},
        "items": [
            {"id": "joins", "kind": "explainer", "tier": 1, "title": "Joins", "dir": "explainers/joins"},
            {"id": "later", "kind": "explainer", "tier": 1, "title": "Later", "dir": "explainers/later"},
            {"id": "mock-1", "kind": "mock", "title": "Mock 1", "html": "finals/m1.html", "solutions_html": "finals/m1_sol.html"},
            {"id": "sheet", "kind": "reference", "title": "Sheet", "html": "finals/sheet.html"},
        ],
        **extra,
    }


def read(path: str) -> str:
    """A file's text."""
    with open(path, encoding="utf-8") as f:
        return f.read()


def page(path: str, body: str = "") -> None:
    """Write a minimal html page."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(f"<!DOCTYPE html><html><body>{body}</body></html>")


class PackTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.study = self.tmp.name
        page(os.path.join(self.study, "explainers/joins/site/index.html"), "joins")
        for rel in ("finals/m1.html", "finals/m1_sol.html", "finals/sheet.html"):
            page(os.path.join(self.study, rel), rel)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def write(self, reg: dict) -> None:
        """Save the registry into the study dir."""
        with open(os.path.join(self.study, "registry.json"), "w", encoding="utf-8") as f:
            json.dump(reg, f)

    def test_bundle_is_the_default(self) -> None:
        self.assertTrue(bundled(registry()))
        self.assertFalse(bundled(registry(publish="pages")))

    def test_bundle_names(self) -> None:
        self.assertEqual(bundle_name("hub"), "index.html")
        self.assertEqual(bundle_name("sources"), "sources.html")
        self.assertEqual(bundle_name("mock-1:sol"), "mock-1-solutions.html")
        self.assertEqual(bundle_name("joins"), "joins.html")

    def test_resolve_links_built_pages_by_file_name(self) -> None:
        items = {i["id"]: i for i in resolve(registry(), self.study)["items"]}
        self.assertEqual(items["joins"]["url"], "joins.html")
        self.assertNotIn("url", items["later"])   # not built: no link, never a dead one
        self.assertEqual(items["mock-1"]["url"], "mock-1.html")
        self.assertEqual(items["mock-1"]["solutions_url"], "mock-1-solutions.html")
        self.assertEqual(items["sheet"]["url"], "sheet.html")

    def test_resolve_overrides_stale_per_page_urls(self) -> None:
        reg = registry()
        reg["items"][1]["url"] = "https://claude.ai/artifact/old"
        reg["hub"] = {"url": "https://claude.ai/artifact/hub"}
        out = resolve(reg, self.study)
        self.assertEqual(out["hub"]["url"], "index.html")
        self.assertNotIn("url", out["items"][1])
        self.assertEqual(reg["items"][1]["url"], "https://claude.ai/artifact/old")   # input untouched

    def test_resolve_sources_page(self) -> None:
        reg = registry(sources={"files": [{"key": "L05", "title": "L05", "path": "/x/l05.pdf", "asset": "/_blob/1"}]})
        self.assertEqual(resolve(reg, self.study)["sources"]["url"], "sources.html")

    def test_pages_mode_keeps_registry_urls(self) -> None:
        reg = registry(publish="pages")
        reg["items"][0]["url"] = "https://claude.ai/artifact/joins"
        self.assertIs(resolve(reg, self.study), reg)

    def test_ids_that_cannot_be_file_names_are_refused(self) -> None:
        for bad in ("index", "sources", "a/b", "two words"):
            reg = registry()
            reg["items"][0]["id"] = bad
            with self.assertRaises(SystemExit, msg=bad):
                resolve(reg, self.study)

    def test_assemble_copies_flat_and_drops_stale_files(self) -> None:
        reg = registry()
        page(os.path.join(self.study, "explainers/hub/index.html"), "hub")
        page(os.path.join(self.study, "bundle/removed.html"))
        names = sorted(n for n, _, _ in assemble(self.study, reg))
        self.assertEqual(names, ["index.html", "joins.html", "mock-1-solutions.html", "mock-1.html", "sheet.html"])
        self.assertEqual(sorted(os.listdir(os.path.join(self.study, "bundle"))), names)

    def test_calls_split_on_count_and_size(self) -> None:
        many = [(f"p{i}.html", "", 1) for i in range(300)]
        self.assertEqual([len(c) for c in calls(many)], [256, 44])
        big = [("a.html", "", 40 << 20), ("b.html", "", 30 << 20)]
        self.assertEqual([len(c) for c in calls(big)], [1, 1])

    def test_hub_rail_and_bundle_link_by_file_name(self) -> None:
        self.write(registry())
        for script in ("hub.py", "nav.py", "bundle.py"):
            subprocess.run([sys.executable, os.path.join(SCRIPTS, script), self.study], check=True, capture_output=True)
        hub = read(os.path.join(self.study, "bundle", "index.html"))
        for href in ('href="joins.html"', 'href="mock-1.html"', 'href="mock-1-solutions.html"', 'href="sheet.html"'):
            self.assertIn(href, hub)
        self.assertIn("not built yet", hub)   # the unbuilt explainer
        joins = read(os.path.join(self.study, "bundle", "joins.html"))
        self.assertIn('href="index.html"', joins)   # the rail leads back to the hub
        self.assertNotIn("file://", hub + joins)


if __name__ == "__main__":
    unittest.main()
