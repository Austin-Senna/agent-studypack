"""Registry resolution, the bundle and the hub's links, on a small pack built in a temp dir.

    python3 -m unittest discover -s skills/studypack/tests
"""
import ast
import glob
import json
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")
TOPDF = os.path.join(SCRIPTS, "..", "..", "code-explainer", "scripts", "topdf.py")
sys.path.insert(0, SCRIPTS)

from bundle import assemble, calls  # noqa: E402
from nav import rail  # noqa: E402
from pack import tutor_mismatches  # noqa: E402
from packdata import linked_umbrella, page_block, sliced, write_shared  # noqa: E402
from registry import bundle_name, bundled, check_names, explainers, moved_links, pages, resolve, topic_groups  # noqa: E402

from codeslice import Slicer  # noqa: E402  (packdata puts its folder on the path)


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


def topic_registry() -> dict:
    """The same pack in topic mode, with its topics listed out of order and notes paired to one."""
    reg = registry(mode="topic")
    del reg["tiers"]
    for item, order in zip(reg["items"], (10, 9)):
        del item["tier"]
        item["order"] = order
    reg["items"].append({"id": "code", "kind": "notes", "pairs": "joins", "title": "Join code", "html": "notes/code.html"})
    return reg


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

    def test_no_script_needs_a_newer_python_than_the_readme_says(self) -> None:
        # Before 3.12 a backslash inside an f-string's braces is a syntax error.
        for path in glob.glob(os.path.join(SCRIPTS, "..", "..", "*", "scripts", "*.py")):
            source = read(path)
            for part in (n for n in ast.walk(ast.parse(source)) if isinstance(n, ast.FormattedValue)):
                self.assertNotIn("\\", ast.get_source_segment(source, part.value) or "", f"{path}:{part.lineno}")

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
        for bad in ("hub", "index", "sources", "a/b", "two words"):
            reg = registry()
            reg["items"][0]["id"] = bad
            with self.assertRaises(SystemExit, msg=bad):
                resolve(reg, self.study)

    def test_pages_that_would_share_a_bundle_file_are_refused(self) -> None:
        reg = registry()
        reg["items"].append({"id": "mock-1-solutions", "kind": "reference", "title": "x", "html": "finals/x.html"})
        with self.assertRaisesRegex(SystemExit, "mock-1-solutions.html"):
            check_names(reg)
        with self.assertRaises(SystemExit):
            resolve(reg, self.study)
        check_names(registry())   # the plain pack is fine

    def test_pages_differing_only_in_case_are_refused(self) -> None:
        reg = registry()
        reg["items"].append({"id": "Joins", "kind": "reference", "title": "x", "html": "finals/x.html"})
        with self.assertRaisesRegex(SystemExit, "Joins"):
            check_names(reg)

    def test_moved_links_map_old_artifacts_to_bundle_files(self) -> None:
        reg = registry(hub={"url": "https://claude.ai/artifact/HUB"},
                       sources={"url": "https://claude.ai/artifact/SRC", "files": [{"key": "L05", "title": "L05", "path": "/x", "asset": "/_blob/1"}]})
        reg["items"][0]["url"] = "https://claude.ai/artifact/JOINS"
        reg["items"][1]["url"] = "https://claude.ai/artifact/LATER"   # not built now: no bundle page to send it to
        reg["items"][2]["solutions_url"] = "https://claude.ai/artifact/SOL"
        links = moved_links(reg, resolve(reg, self.study))
        self.assertEqual(links, {"https://claude.ai/artifact/HUB": "index.html", "https://claude.ai/artifact/SRC": "sources.html",
                                 "https://claude.ai/artifact/JOINS": "joins.html", "https://claude.ai/artifact/SOL": "mock-1-solutions.html"})
        self.assertEqual(moved_links(reg | {"publish": "pages"}, reg | {"publish": "pages"}), {})

    def test_relink_moves_citations_off_old_artifacts(self) -> None:
        reg = registry(sources={"url": "https://claude.ai/artifact/SRC", "files": [{"key": "L05", "title": "L05", "path": "/x/l05.pdf", "asset": "/_blob/1"}]})
        reg["items"][0]["url"] = "https://claude.ai/artifact/JOINS"
        self.write(reg)
        d = os.path.join(self.study, "explainers", "joins")
        node = {"id": "n", "sources": [{"label": "L05", "url": "https://claude.ai/artifact/SRC#L05-18"}],
                "spiral": {"intuition": "See [L05 s.18](https://claude.ai/artifact/SRC#L05-18), [joins](https://claude.ai/artifact/JOINS), [paper](https://arxiv.org/abs/1) and [L05 s.2](file:///x/l05.pdf#page=2)."}}
        with open(os.path.join(d, "nodes.json"), "w", encoding="utf-8") as f:
            json.dump({"meta": {"sources": []}, "nodes": [node]}, f)
        with open(os.path.join(d, "sources.json"), "w", encoding="utf-8") as f:
            json.dump([{"label": "L05", "url": "https://claude.ai/artifact/SRC#L05"}], f)
        subprocess.run([sys.executable, os.path.join(SCRIPTS, "sources.py"), self.study, "relink"], check=True, capture_output=True)
        out = json.loads(read(os.path.join(d, "nodes.json")))["nodes"][0]
        self.assertEqual(out["sources"][0]["url"], "sources.html#L05-18")
        self.assertEqual(out["spiral"]["intuition"],
                         "See [L05 s.18](sources.html#L05-18), [joins](joins.html), [paper](https://arxiv.org/abs/1) and [L05 s.2](sources.html#L05-2).")
        self.assertEqual(json.loads(read(os.path.join(d, "sources.json")))[0]["url"], "sources.html#L05")

    def test_relink_reads_the_slide_from_a_page_fragment(self) -> None:
        reg = registry(sources={"files": [{"key": "L05", "title": "L05", "path": "/x/My Course/l05.pdf", "asset": "/_blob/1"}]})
        self.write(reg)
        d = os.path.join(self.study, "explainers", "joins")
        node = {"id": "n", "sources": [{"label": "L05", "url": "file:///x/My%20Course/l05.pdf#page=7"},
                                       {"label": "L05", "locator": "s.9", "url": "file:///x/My%20Course/l05.pdf#page=7"}],
                "spiral": {"intuition": "[Lecture 5](file:///x/My%20Course/l05.pdf#page=3)"}}
        with open(os.path.join(d, "nodes.json"), "w", encoding="utf-8") as f:
            json.dump({"meta": {"sources": []}, "nodes": [node]}, f)
        subprocess.run([sys.executable, os.path.join(SCRIPTS, "sources.py"), self.study, "relink"], check=True, capture_output=True)
        out = json.loads(read(os.path.join(d, "nodes.json")))["nodes"][0]
        self.assertEqual([s["url"] for s in out["sources"]], ["sources.html#L05-7", "sources.html#L05-9"])   # the locator wins
        self.assertEqual(out["spiral"]["intuition"], "[Lecture 5](sources.html#L05-3)")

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

    def test_shared_files_give_the_chat_the_whole_pack(self) -> None:
        reg = registry()
        reg["items"].append({"id": "code", "kind": "notes", "title": "My code", "html": "notes/code.html"})
        self.write_topic("joins")
        source = [{"label": "Paper", "url": "https://x.org", "text": "full text"}]
        for name in ("joins", "later"):
            os.makedirs(os.path.join(self.study, "explainers", name), exist_ok=True)
            with open(os.path.join(self.study, "explainers", name, "sources.json"), "w", encoding="utf-8") as f:
                json.dump(source, f)
        with open(os.path.join(self.study, "a.py"), "w", encoding="utf-8") as f:
            f.write("def one():\n    return 1\n\n\ndef two():\n    return 2\n")
        with open(os.path.join(self.study, "books.json"), "w", encoding="utf-8") as f:
            json.dump({"books": {"code.pdf": {"sections": [["Part 1", "a.py"], ["Intro", "missing.md"]]}}}, f)
        with tempfile.TemporaryDirectory() as out:
            names = [name for name, _, _ in write_shared(self.study, reg, out)]
            pack = json.loads(read(os.path.join(out, "pack.json")))
        self.assertEqual(names, ["pack.json", "study.js", "study.css"])
        self.assertEqual([t["id"] for t in pack["topics"]], ["joins"])
        self.assertEqual(pack["sources"], source, "a source two topics share is kept once")
        self.assertEqual(list(pack["code"][0]["texts"]), ["one", "two"])
        self.assertIn("return 1", pack["code"][0]["texts"]["one"])

    def notes_texts(self, item: dict, books: dict, files: dict) -> dict:
        """What the tutor can read of one notes page, by name."""
        for rel, text in files.items():
            os.makedirs(os.path.dirname(os.path.join(self.study, rel)), exist_ok=True)
            with open(os.path.join(self.study, rel), "w", encoding="utf-8") as f:
                f.write(text)
        with open(os.path.join(self.study, "books.json"), "w", encoding="utf-8") as f:
            json.dump({"books": books}, f)
        self.write_topic("joins")
        reg = registry()
        reg["items"].append({"id": "code", "kind": "notes", "pairs": "joins", "title": "Notes", **item})
        with tempfile.TemporaryDirectory() as out:
            write_shared(self.study, reg, out)
            (page_notes,) = json.loads(read(os.path.join(out, "pack.json")))["code"]
        self.assertEqual((page_notes["page"], page_notes["topic"]), ("code", "joins"))
        return page_notes["texts"]

    def test_the_tutor_reads_the_prose_of_a_notes_page_beside_its_functions(self) -> None:
        long = "# Long\n" + "x" * 90000
        texts = self.notes_texts({"html": "html/code.html"},
                                 {"code.pdf": {"sections": [["How it works", "n/a.md", ""], ["The code", "n/a.py", ""], ["Index", "n/i.txt", ""], ["Long", "n/l.md", ""]]}},
                                 {"n/a.md": "# A page fault\n\nThe monitor checks it.", "n/a.py": "def one():\n    return 1\n", "n/i.txt": "00  INDEX", "n/l.md": long})
        self.assertEqual(list(texts), ["How it works", "one", "Index", "Long"])
        self.assertIn("The monitor checks it.", texts["How it works"])
        self.assertLess(len(texts["Long"]), 30000, "one long section cannot fill a prompt")

    def test_a_notes_page_built_by_hand_names_the_folder_of_its_text(self) -> None:
        texts = self.notes_texts({"html": "notes/bb/site/bb.html", "src": "notes/bb"}, {},
                                 {"notes/bb/02.md": "No heading", "notes/bb/01.md": "Intro.\n\n# Boot\n\nFirst.", "notes/bb/build.py": "def main():\n    pass\n"})
        self.assertEqual(list(texts), ["Boot", "02"], "in file order, by heading, and not the script that built it")

    def test_notes_are_credited_to_the_umbrella_their_part_links_to(self) -> None:
        self.notes_texts({"html": "html/code.html"},
                         {"code.pdf": {"sections": [["Start", "n/0.md", ""], ["1. Join: guide", "n/1.md", ""], ["1. Join: code", "n/1.c", ""], ["2. Sort", "n/2.py", ""], ["3. Ideas", "n/3.md", ""]]}},
                         {"n/0.md": "Read this first.", "n/1.md": "On [joins](joins.html#a).", "n/1.c": "int lock(void)\n{\n\treturn 0;\n}\n",
                          "n/2.py": "# See other-joins.html#a and joins.html#gone\ndef two():\n    return 2\n", "n/3.md": "joins.html#a"})
        reg = registry()
        reg["items"].append({"id": "code", "kind": "notes", "pairs": "joins", "title": "Notes", "html": "html/code.html"})
        with tempfile.TemporaryDirectory() as out:
            write_shared(self.study, reg, out)
            (notes,) = json.loads(read(os.path.join(out, "pack.json")))["code"]
        self.assertEqual({name: a["umbrella"] for name, a in notes["about"].items()},
                         {"Start": None, "1. Join: guide": "joins#a", "lock": "joins#a", "two": None, "3. Ideas": "joins#a"})
        self.assertEqual(notes["about"]["lock"]["view"], "s03-1")
        shared = lambda page: json.loads(page_block(self.study, reg, page).split("window.PACK=")[1].split("</script>")[0].replace("<\\/", "</"))
        self.assertEqual((shared("code")["pairs"], shared("code")["views"]), ("joins", {"s02-1": "joins#a", "s03-1": "joins#a", "s05-3": "joins#a"}))
        self.assertNotIn("views", shared("joins"))
        self.assertTrue(shared("hub")["topics"][0]["sections"][0]["code"])

    def test_a_file_is_on_the_first_umbrella_it_links_to_unless_it_links_to_most(self) -> None:
        umbrellas = [f"t#{x}" for x in "abcde"]
        links = lambda ids: " ".join(f"t.html#{x}" for x in ids)
        self.assertEqual(linked_umbrella(links("xba"), "t", umbrellas), "t#b")
        self.assertIsNone(linked_umbrella(links("bac"), "t", umbrellas))
        self.assertEqual(linked_umbrella(links("ba"), "t", umbrellas[:2]), "t#b", "two links are never an overview")
        self.assertIsNone(linked_umbrella("Nothing.", "t", umbrellas))

    def test_a_function_keeps_the_idea_written_above_it(self) -> None:
        c = "/* ---- lock  (src/a.c:9)\n * IDEA Take the lock.\n *      Then check. */\nint lock(void)\n{\n\treturn 0;\n}\n\n/* ---- bare  (src/a.c:20) */\nint bare(void)\n{\n\treturn 1;\n}\n"
        py = "# ---- one  (b.py:3)\n# IDEA Return one.\ndef one():\n    return 1\n"
        texts = self.notes_texts({"html": "html/code.html"}, {"code.pdf": {"sections": [["C", "a.c", ""], ["Py", "b.py", ""]]}}, {"a.c": c, "b.py": py})
        self.assertEqual(texts["lock"], c.split("\n\n")[0] + "\n")
        self.assertEqual(texts["bare"], c.split("\n\n")[1])
        self.assertEqual(texts["one"], py)

    def notes_page(self, text: str, **files) -> subprocess.CompletedProcess:
        """Build a one-section notes page from `text`, beside `files` in its fig folder."""
        os.makedirs(os.path.join(self.study, "n", "fig"), exist_ok=True)
        for name, data in {"../a.md": text.encode(), **files}.items():
            with open(os.path.join(self.study, "n", "fig", name.replace("_", ".")), "wb") as f:
                f.write(data)
        with open(os.path.join(self.study, "books.json"), "w", encoding="utf-8") as f:
            json.dump({"books": {"code.pdf": {"sections": [["A", "n/a.md", ""]]}}}, f)
        return subprocess.run([sys.executable, TOPDF, self.study, "--web-only"],
                              capture_output=True, text=True)

    def test_notes_pages_render_links_and_drop_targets_that_cannot_work(self) -> None:
        text = ("See [the `set_pt` call](blackbox.html#page-faults), **[bold](https://x.org/a_(b)?q=1&r=2)** and [mail](mailto:a@b.c).\n\n"
                "- [here](#s01-a)\n\n| [cell](x.html) |\n|---|\n\nNot [run](javascript:alert), [disk](file:///x/y) or [host](//evil.org), nor `a[i](x)`.\n\n"
                '[quote](x"onclick="y)')
        self.assertEqual(self.notes_page(text).returncode, 0)
        out = read(os.path.join(self.study, "html", "code.html"))
        for want in ('<a href="blackbox.html#page-faults">the <code>set_pt</code> call</a>',
                     '<strong><a href="https://x.org/a_(b)?q=1&amp;r=2">bold</a></strong>', '<a href="mailto:a@b.c">mail</a>',
                     '<li><a href="#s01-a">here</a></li>', '<th><a href="x.html">cell</a></th>',
                     "Not run, disk or host, nor <code>a[i](x)</code>.", '<a href="x&quot;onclick=&quot;y">quote</a>'):
            self.assertIn(want, out)

    def test_a_link_in_a_code_comment_is_a_link_on_the_page(self) -> None:
        self.notes_texts({"html": "html/code.html"}, {"code.pdf": {"sections": [["C", "n/a.c", ""]]}}, {"n/a.c":
            "/*\n * Idea: [Granules <1>](cca-design.html#granules), [spec](https://x.org/a?b=1&c=2)\n */\n"
            "int f(void) // see [f](b.html)\n{\n\t/* ops[i](vcpu), [x](javascript:y.html) */\n\treturn g(\"[t](u.html)\");\n}\n"})
        subprocess.run([sys.executable, TOPDF, self.study, "--web-only"], check=True, capture_output=True)
        out = read(os.path.join(self.study, "html", "code.html"))
        for want in ('Idea: <a href="cca-design.html#granules">Granules &lt;1&gt;</a>, <a href="https://x.org/a?b=1&amp;c=2">spec</a>',
                     'see <a href="b.html">f</a>', "ops[i](vcpu), [x](javascript:y.html)", "&quot;[t](u.html)&quot;"):
            self.assertIn(want, out)

    def test_the_contents_list_a_part_once_with_its_sections_under_it(self) -> None:
        def book(name: str, **cfg) -> str:
            titles = ("Start here", "1. The switch: guide", "1. The switch: C code", "Locks: state", "PART 2: A", "PART 2: B")
            os.makedirs(os.path.join(self.study, "n"), exist_ok=True)
            for i in range(len(titles)):
                with open(os.path.join(self.study, "n", f"{i}.md"), "w", encoding="utf-8") as f:
                    f.write("Text.")
            with open(os.path.join(self.study, "books.json"), "w", encoding="utf-8") as f:
                json.dump({"books": {f"{name}.pdf": {"sections": [[t, f"n/{i}.md", "about"] for i, t in enumerate(titles)], **cfg}}}, f)
            subprocess.run([sys.executable, TOPDF, self.study, "--web-only"], check=True, capture_output=True)
            return read(os.path.join(self.study, "html", f"{name}.html"))
        out = book("KVMARM_notes", title="KVM/ARM notes")
        side = out.split("<nav class=bk-side")[1].split("</nav>")[0]
        self.assertIn('<li><a href="#s01-0">Start here</a></li><li><p class=bk-part>1. The switch</p>'
                      '<ol><li><a href="#s02-1">guide</a></li><li><a href="#s03-2">C code</a></li></ol></li>'
                      '<li><a href="#s04-3">Locks: state</a></li><li><p class=bk-part>Part 2</p>', side)
        toc = out.split("<ol class=toc-list>")[1].split("</section>")[0]
        self.assertEqual(toc.count("1. The switch"), 1)
        self.assertIn('<a href="#s02-1"><b>guide</b><span>about</span></a>', toc)
        self.assertIn("<h1>KVM/ARM notes</h1>", out)
        self.assertIn("<h1>Other notes</h1>", book("Other_notes"))

    def test_only_the_theme_says_how_prose_looks(self) -> None:
        # A size or typeface set again for one kind of page is how notes and topics drifted apart.
        for path in (TOPDF, os.path.join(SCRIPTS, "..", "..", "topic-explainer", "assets", "explainer.css")):
            self.assertNotRegex(read(path), r"\.(layer|prose-root|node) (h[1-6]|p|li|strong|code|a|table)\b[^{}]*\{[^}]*font")

    def test_notes_pages_carry_their_images(self) -> None:
        built = self.notes_page('![Who owns a page. Source: "X", Fig. 1.](fig/a.png)\n\nInline ![dot](fig/b.svg) too.',
                                a_png=b"\x89PNG", b_svg=b'<?xml version="1.0"?><svg viewBox="0 0 1 1"><path style="fill:var(--ink)"/></svg>')
        self.assertEqual(built.returncode, 0, built.stderr)
        out = read(os.path.join(self.study, "html", "code.html"))
        self.assertIn('<figure><img src="data:image/png;base64,iVBORw==" alt="Who owns a page. Source: &quot;X&quot;, Fig. 1.">'
                      '<figcaption>Who owns a page. Source: &quot;X&quot;, Fig. 1.</figcaption></figure>', out)
        self.assertIn('Inline <svg viewBox="0 0 1 1"><path style="fill:var(--ink)"/></svg> too.', out, "inline, so it follows the theme")

    def test_an_svg_that_carries_code_stops_the_build(self) -> None:
        for bad in (b'<svg><script>alert(1)</script></svg>', b'<svg onload="x()"></svg>', b'<svg/onload="x()"></svg>',
                    b'<svg><a href="javascript:x()">a</a></svg>', b'<svg><foreignObject><b>x</b></foreignObject></svg>',
                    b'<svg><use href="https://x.org/a.svg#b"/></svg>', b'<svg><use href="data:image/svg+xml,x"/></svg>',
                    b'<svg><style>@import "https://x.org/a.css";</style></svg>', b'<svg><rect fill="url(https://x.org/a)"/></svg>',
                    b'<svg><set attributeName="href" to="java&#115;cript:x()"/></svg>', b'<!DOCTYPE svg [<!ENTITY a "b">]><svg/>',
                    b'<svg><rect</svg>'):
            built = self.notes_page("![dot](fig/b.svg)", b_svg=bad)
            self.assertNotEqual(built.returncode, 0, bad)
            self.assertIn("b.svg", built.stderr)

    def test_a_missing_image_stops_the_build_and_is_named(self) -> None:
        for src in ("fig/gone.png", "https://x.org/a.png"):
            built = self.notes_page(f"![x]({src})")
            self.assertNotEqual(built.returncode, 0)
            self.assertIn(src, built.stderr)

    def test_the_pdf_prints_the_words_of_a_link_and_of_an_image(self) -> None:
        code = "import topdf; print(topdf.inline_md('A [`b` c](x.html) and ![a drawing](fig/a.png).'))"
        out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True,
                             cwd=os.path.join(SCRIPTS, "..", "..", "code-explainer", "scripts"), env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}).stdout
        self.assertNotIn("](", out)
        self.assertIn("a drawing", out)
        self.assertNotIn("x.html", out)

    def test_a_function_is_sliced_where_it_is_defined_not_where_it_is_named(self) -> None:
        lookup = "static int lookup(int a,\n\t\t  int b)\n{\n\treturn a; /* found (it) { */\n}\n"
        lock = "int lock(int a) __must_hold(&x)\n{\n\treturn a;\n}\n"
        before = {
            "a call over two lines": "int caller(void)\n{\n\tif (x &&\n\t    lock(1)) {\n\t\tlookup(1,\n\t\t       2);\n\t}\n\treturn lookup(1,\n\t\t      2);\n}\n\n",
            "a comment": "/*\n * lookup   (from the table), then\ncalls lock   (from the table)\nand int lookup   (as above)\n */\n// int lock (x)\n\n",
            "a prototype over two lines": "static int lookup(int a,\n\t\t  int b);\nint lock(int\n\t a);\n\n",
        }
        path = os.path.join(self.study, "a.c")
        for what, text in before.items():
            with self.subTest(what):
                with open(path, "w", encoding="utf-8") as f:
                    f.write(text + lookup + "\n" + lock)
                source = Slicer({"a.c": path}, {})
                self.assertEqual(source.fn("lookup").split("\n", 1)[1], lookup)
                self.assertEqual(source.fn("lock").split("\n", 1)[1], lock)
                self.assertEqual([n for n in source.defined("a.c") if n != "caller"], ["lookup", "lock"])
                self.assertEqual(sliced(path)["lookup"].split("\n", 1)[1], lookup)

    def test_methods_and_functions_of_other_languages_are_still_found(self) -> None:
        for name, text, want in (
            ("A.java", "class A {\n  int f() { return g(1,\n    2); }\n  int g(int a, int b) throws E {\n    return a;\n  }\n}\n", "  int g(int a, int b) throws E {\n    return a;\n  }\n"),
            ("a.cpp", "A::g(int a) : x(a), y(2) {\n  z();\n}\n", "A::g(int a) : x(a), y(2) {\n  z();\n}\n"),
            ("a.js", "run(() => {\n  g(1,\n    2);\n});\nclass A {\n  g(a, b) {\n    return a;\n  }\n}\n", "  g(a, b) {\n    return a;\n  }\n"),
            ("b.js", "const g = (a) => {\n  return a;\n};\n", "const g = (a) => {\n  return a;\n};\n"),
            ("a.go", "func (s *S) g(a int) (int, error) {\n\treturn a, nil\n}\n", "func (s *S) g(a int) (int, error) {\n\treturn a, nil\n}\n"),
            ("a.rs", "pub fn g(x: [u8; 2]) -> [u8; 2] {\n    x\n}\n", "pub fn g(x: [u8; 2]) -> [u8; 2] {\n    x\n}\n"),
            ("a.py", "x = g(1,\n  2)\ndef g(a, b):\n    return a\n", "def g(a, b):\n    return a\n"),
        ):
            with self.subTest(name):
                path = os.path.join(self.study, name)
                with open(path, "w", encoding="utf-8") as f:
                    f.write(text)
                self.assertEqual(Slicer({name: path}, {}).fn("g").split("\n", 1)[1], want)

    def test_every_page_gets_the_outlines_only_once_a_topic_is_built(self) -> None:
        self.assertEqual(page_block(self.study, registry(), "hub"), "")
        self.write_topic("joins")
        block = page_block(self.study, registry(), "mock-1")
        self.assertIn('src="study.js"', block)
        data = json.loads(block.split("window.PACK=")[1].split("</script>")[0].replace("<\\/", "</"))
        self.assertEqual((data["page"], [t["id"] for t in data["topics"]]), ("mock-1", ["joins"]))

    def test_every_page_has_its_tick_on_the_hub_right_before_its_name_and_none_on_the_rail(self) -> None:
        self.write_topic("joins")
        reg = registry()
        reg["items"].append({"id": "code", "kind": "notes", "pairs": "joins", "title": "Join code", "html": "notes/code.html"})
        hub = self.hub(reg)
        self.assertIn('data-topic-levels="joins"', hub)
        for id, before in (("joins", '<div class="t">'), ("later", '<div class="t">'), ("mock-1", '<span class="t">'),
                           ("sheet", '<div class="t">'), ("code", '<div class="pair">')):
            self.assertEqual(hub.count(f'data-done="{id}"'), 1, id)
            self.assertIn(f'{before}<button class="tick" data-done="{id}"', hub)
        for here in ("joins", "code", "hub"):
            self.assertEqual(rail(reg, here).split("</nav>")[0].count("<button"), 1, "only the one that opens the menu")

    def test_the_hub_has_one_bar_and_it_is_the_levels(self) -> None:
        self.write_topic("joins")
        self.assertEqual(self.hub(registry()).count("data-pack-levels"), 1)
        self.assertNotIn("understood</div>", self.hub(registry()))
        self.assertNotIn('class="bar"', self.hub(registry()))

    def test_the_readers_own_skills_have_a_group_after_the_topics_hidden_until_there_is_one(self) -> None:
        self.assertNotIn("data-own", self.hub(registry()))
        self.write_topic("joins")
        hub = self.hub(registry())
        self.assertIn('<section data-own hidden><h2>Your own</h2><ul class="topic-levels" data-own-rows></ul>', hub)
        self.assertLess(hub.index('data-topic-levels="joins"'), hub.index('data-own-rows'))
        self.assertLess(hub.index('data-own-rows'), hub.index("<h2>Mock exams</h2>"))

    def test_a_topic_built_at_another_quiz_depth_than_the_pack_is_named(self) -> None:
        with tempfile.TemporaryDirectory() as study:
            for id, meta in (("joins", {"tutor": "light"}), ("later", {})):
                os.makedirs(os.path.join(study, "explainers", id))
                with open(os.path.join(study, "explainers", id, "nodes.json"), "w", encoding="utf-8") as f:
                    json.dump({"meta": meta, "nodes": []}, f)
            self.assertEqual(tutor_mismatches(registry(tutor="light"), study), [("later", "full")])
            self.assertEqual(tutor_mismatches(registry(), study), [("joins", "light")])

    def test_mode_defaults_to_exam_and_groups_by_tier(self) -> None:
        reg = registry(tiers={"1": ["First", ""], "2": ["Second", ""]})
        reg["items"][0]["tier"] = 2
        self.assertEqual([(name, [e["id"] for e in es]) for _, name, es in topic_groups(reg)], [("First", ["later"]), ("Second", ["joins"])])
        self.assertEqual(topic_groups(reg), topic_groups(reg | {"mode": "exam"}))
        self.assertEqual([e["id"] for e in explainers(reg)], ["later", "joins"])

    def test_topic_mode_follows_order_on_the_hub_the_rail_and_for_the_tutor(self) -> None:
        reg = topic_registry()
        self.write(reg)
        for name in ("joins", "later"):
            self.write_topic(name)
        page(os.path.join(self.study, "notes/code.html"))
        for script in ("hub.py", "nav.py", "bundle.py"):
            subprocess.run([sys.executable, os.path.join(SCRIPTS, script), self.study], check=True, capture_output=True)
        hub = read(os.path.join(self.study, "explainers", "hub", "index.html"))
        order = lambda html, mark: [html.index(mark % name) for name in ("later", "joins")]
        levels = order(hub, 'data-topic-levels="%s"')
        self.assertEqual(levels, sorted(levels))
        self.assertIn("<h2>Topics</h2>", hub)
        self.assertGreater(hub.rindex("Join code"), levels[1], "paired notes sit in their topic's row")
        links = rail(resolve(reg, self.study), "hub")
        self.assertIn("<summary>Topics</summary>", links)
        self.assertEqual(order(links, 'href="%s.html"'), sorted(order(links, 'href="%s.html"')))
        pack = json.loads(read(os.path.join(self.study, "bundle", "pack.json")))
        self.assertEqual([t["id"] for t in pack["topics"]], ["later", "joins"])

    def test_the_hub_shows_a_tier_by_name_without_narrating_it(self) -> None:
        reg = registry()
        reg["tiers"]["1"] = ["First things", "why these come first"]
        self.write(reg)
        subprocess.run([sys.executable, os.path.join(SCRIPTS, "hub.py"), self.study], check=True, capture_output=True)
        hub = read(os.path.join(self.study, "explainers", "hub", "index.html"))
        self.assertIn("First things", hub)
        self.assertNotIn("why these come first", hub)

    def hub(self, reg: dict) -> str:
        """The hub page built from this registry."""
        self.write(reg)
        subprocess.run([sys.executable, os.path.join(SCRIPTS, "hub.py"), self.study], check=True, capture_output=True)
        return read(os.path.join(self.study, "explainers", "hub", "index.html"))

    def write_topic(self, name: str) -> None:
        """The topic.json a pack build of one topic leaves beside its page."""
        path = os.path.join(self.study, "explainers", name, "site", "topic.json")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        page(os.path.join(os.path.dirname(path), "index.html"))
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"outline": {"id": name, "title": name, "sections": [{"ref": f"{name}#a", "topic": name, "title": "A", "priority": 0}], "known": []},
                       "topic": {"id": name, "meta": {"title": name}, "nodes": []}}, f)


if __name__ == "__main__":
    unittest.main()
