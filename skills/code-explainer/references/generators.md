# Generators: notes.py + gen_cheatsheet.py + gen_study_code.py

Layout inside the user's repo:

```
<repo>/study/
  books.json                 # which files go in which PDF, compact flag
  00_START_HERE.md           # reading order table, "whole assignment in 5 lines", "30 minutes only"
  bg1_*.md ... bg4_*.md      # background chapters (concepts the parts rely on)
  study_partN_*.c|.go|.md    # guided per-part notes (intro comment / code / TRAPS block)
  cheatsheet/00_INDEX.txt    # part -> functions (file:line), numbers, rules, errors, call chains
  cheatsheet/01_helpers.*    # generated
  cheatsheet/NN_partX_*.*    # generated, one per part
  cheatsheet_quiz_answers.*  # bug -> symptom -> fix, math templates, one-liners, skeletons
  mock_quiz_N.md + mock_quiz_N_solutions.md
  build/notes.py, build/gen_cheatsheet.py, build/gen_study_code.py
  pdf/                       # output
```

## notes.py

```python
NOTES = {
    "kv_read_block": ("All metadata I/O is one synchronous read of one block.", [
        ("lseek(fd, block * BLOCK_SIZE", "byte offset = block number * 4096"),
    ]),
    "kv_alloc": ("""Allocation policy, caller holds the lock:
  next blocks free  -> extend in place
  otherwise         -> copy to a free run of the new size, then free the old run
  no run            -> -ENOSPC even if enough blocks are free in total""", [
        ("find_free_run(st, new_nblocks)", "lowest free run of the NEW size"),
    ]),
}
```

- One entry per function the user wrote (coverage check enforces it). Multi-line ideas for
  the complicated ones.
- A mark matches the first line containing the substring AFTER the previous mark's line, so
  list marks in source order, one per line (two notes on one line: merge them).

## gen_cheatsheet.py (pattern)

```python
import os, sys
sys.path.insert(0, "<code-explainer skill dir>/scripts")
from codeslice import Slicer
from notes import NOTES

REPO = ...; OUT = os.path.join(REPO, "study", "cheatsheet")
s = Slicer({"store.c": f"{REPO}/store.c", "mkstore.c": f"{REPO}/mkstore.c"}, NOTES)
s.check_coverage()

def block(title):
    return f"\n/* ============================== {title} ============================== */\n"

def write(fname, parts):
    open(os.path.join(OUT, fname), "w").write("\n".join(parts).rstrip() + "\n")

write("01_helpers.c", [
    """/*
 * 01  HELPERS
 *   helper          returns              lock?      sleeps  used in
 *   kv_read_block   0 / -errno           caller's   yes     everywhere
 *   ...
 */""",
    block("I/O"), s.fn("kv_read_block"), s.fn("kv_get_inode"),
])
write("03_open_part4.c", [
    "/*\n * 03  PART 4: open\n *   main -> ... (call chain, key facts in 5-10 lines)\n */",
    block("ops"), s.block(r"static const struct store_ops kv_ops = \{.*?\n\};", "store.h"),
    block("implementation"), s.fn("kv_open"), s.fn("kv_close"),
    "/* helpers used (section 01): kv_read_block, kv_get_inode */",
])
```

## gen_study_code.py (pattern)

Each `study_partN_*.c` keeps its hand-written intro comment (top: GOAL, WHO CALLS US, the idea)
and its TRAPS / CHECK YOURSELF comment (bottom). The generator replaces only the middle with
section dividers + `s.fn(...)`:

```python
head_end = lines.index(" */") + 1                                    # end of intro comment
traps = next(i for i, l in enumerate(lines) if l.startswith(" * TRAPS"))
tail = max(i for i in range(traps) if lines[i] == "/*")              # start of TRAPS comment
out = lines[:head_end] + [""] + generated.split("\n") + [""] + lines[tail:]
```

For a markdown part (e.g. a userspace tool), regenerate one fenced section between two
headings (`## Formatter code` up to `## Expected values`).

Run order after any code or notes change:

```
python3 study/build/gen_study_code.py
python3 study/build/gen_cheatsheet.py
python3 <code-explainer skill dir>/scripts/topdf.py study
```

## books.json

```json
{"books": {
  "HW6_cheatsheet.pdf": {"compact": true, "sections": [
    ["00_INDEX", "cheatsheet/00_INDEX.txt", "parts -> functions, numbers, errors"],
    ["HELPERS", "cheatsheet/01_helpers.c", "returns, locks, sleeps"],
    ["PART 4: MOUNT", "cheatsheet/03_mount_part4.c", "fill_super, put_super"]]},
  "HW6_study_notes.pdf": {"sections": [["START HERE", "00_START_HERE.md", "reading order"]]},
  "HW6_mock_quizzes.pdf": {"sections": [
    ["MOCK QUIZ 1", "mock_quiz_1.md", "30 min, 100 pts"],
    ["MOCK QUIZ 1: SOLUTIONS", "mock_quiz_1_solutions.md", "answers + rubric"]]}
}}
```

- `"title": "KVM/ARM code notes"` on a book is its web page's heading; without it the file name is.
- When one part has several sections, title them `<part>: <label>` next to each other
  (`"3. World switch: guide"`, `"3. World switch: macros"`). The web page's contents then show one row
  for the part with `guide` and `macros` under it. The contents add no numbers, so put them in the titles.

Markdown subset both renderers support: `#` headings, ```` ``` ```` fences (code highlighted),
tables, `` `code` ``, `**bold**`, `*italic*`, `>` quotes, `---`. No HTML.

- **Lists** (`- ` and `1. `, one level, a wrapped line indented) are real lists on the web page; the PDF
  prints them as typed.
- **Links** `[text](url)`: `https://...`, `http://...`, `mailto:...`, or relative, such as
  `<topic id>.html#<node id>` for a topic page of the same pack. Any other target (`file://`) leaves only
  its text, and so does the PDF. A comment in a code section takes them too, on one line, to a web
  address or an `.html` page: `/* Idea: [granules](cca-design.html#granules) */`.
- **Images** `![caption](figs/x.png)`: svg, png, jpg, gif or webp, with a path relative to the markdown
  file and no spaces in it. Alone on a line it becomes a figure with its caption, so name the source
  there. The image goes into the page itself; a missing file stops the build. An SVG can use the theme's
  colours (`var(--ink)`, `var(--accent)`); give its ids a prefix of their own, since all of a book's
  SVGs share one page. The PDF prints the caption.
