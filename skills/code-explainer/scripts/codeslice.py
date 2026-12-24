"""Slice whole functions out of source files and annotate them.

Language-agnostic: brace languages (C, C++, Go, Java, Rust, JS/TS, C#) end a function at
the matching close brace; Python ends at the first non-blank line indented at or below
the def. Annotations come from a NOTES dict:

    NOTES[name] = (idea, [(line substring, note), ...])

idea   one line or several ("\\n"), printed as a comment block above the function
marks  end-of-line notes; each substring must match a line of the function AFTER the
       previous match, or slicing fails loudly (so notes never silently drift)

Usage (from a per-project generator in <study>/build/):
    import sys; sys.path.insert(0, "<skill>/scripts")
    from codeslice import Slicer
    s = Slicer({"store.c": "/abs/path/store.c"}, NOTES)
    s.fn("kv_lookup")                          # first source that defines it
    s.fn("main", src="mkstore.c")              # pick the source explicitly
    s.check_coverage()                         # every defined function has notes
"""
import os
import re

COMMENT = {"py": "#", "rb": "#", "sh": "#", "go": "//", "rs": "//", "js": "//", "ts": "//",
           "java": "//", "kt": "//", "cs": "//", "swift": "//"}  # C/C++ keep /* */


def _lang(path):
    return os.path.splitext(path)[1].lstrip(".").lower()


def _def_regex(lang, name):
    """Regex for the line that starts the definition of `name`."""
    n = re.escape(name)
    if lang == "py":
        return re.compile(rf"^\s*(async\s+)?def\s+{n}\s*\(")
    if lang == "go":
        return re.compile(rf"^func\s+(\([^)]*\)\s*)?{n}\s*[\[(]")
    if lang == "rs":
        return re.compile(rf"^\s*(pub(\([^)]*\))?\s+)?(async\s+)?(unsafe\s+)?fn\s+{n}\s*[<(]")
    if lang in ("js", "ts", "jsx", "tsx"):
        return re.compile(rf"^\s*(export\s+)?(default\s+)?(async\s+)?(function\s*\*?\s*{n}\s*\(|"
                          rf"(static\s+)?(async\s+)?{n}\s*\([^;]*$|(const|let|var)\s+{n}\s*=)")
    # C, C++, Java, C#, Kotlin-ish: a declaration line naming the function, not a call/prototype
    return re.compile(rf"^\s*[\w<>\[\],\s\*&:~]*\b{n}\s*\([^;]*$")


NOT_CODE = re.compile(r"""/\*.*?\*/|//[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`""", re.S)


def _blank(lines):
    """The same lines with comments and strings blanked, so a name in them is not taken for code."""
    return NOT_CODE.sub(lambda m: re.sub(r"[^\n]", " ", m[0]), "\n".join(lines)).split("\n")


def _has_body(text):
    """Whether a { body follows the parameter list in text: a call or a prototype ends in ; or ) first."""
    depth = 0
    for c in text:
        if c in "()":
            depth += 1 if c == "(" else -1
            if depth < 0:
                return False
        elif depth == 0 and c in "{};":
            return c == "{"
    return False


def _brace_end(lines, i):
    """Index of the line holding the brace that closes the block opened at/after line i."""
    depth, opened = 0, False
    in_block = False
    for j in range(i, len(lines)):
        ln = lines[j]
        k = 0
        while k < len(ln):
            two = ln[k:k + 2]
            if in_block:
                if two == "*/":
                    in_block, k = False, k + 2
                    continue
                k += 1
                continue
            if two == "/*":
                in_block, k = True, k + 2
                continue
            if two == "//":
                break
            c = ln[k]
            if two == "{}":  # Go interface{} / struct{} in a signature: not a block
                if depth == 0 and not ln[k + 2:].strip():
                    return j  # `func f() {}`: empty body
                k += 2
                continue
            if c in "\"'`":
                q, k = c, k + 1
                while k < len(ln) and ln[k] != q:
                    k += 2 if ln[k] == "\\" else 1
                k += 1
                continue
            if c == "{":
                depth, opened = depth + 1, True
            elif c == "}":
                depth -= 1
                if opened and depth == 0:
                    return j
            k += 1
    raise ValueError(f"unbalanced braces from line {i + 1}")


def _indent_end(lines, i):
    """Python: last line of the def starting at line i."""
    base = len(lines[i]) - len(lines[i].lstrip())
    j, last = i + 1, i
    # skip a multi-line signature
    while j < len(lines) and not lines[last].rstrip().endswith(":"):
        last, j = j, j + 1
    while j < len(lines):
        ln = lines[j]
        if ln.strip():
            if len(ln) - len(ln.lstrip()) <= base:
                break
            last = j
        j += 1
    return last


class Slicer:
    def __init__(self, sources, notes):
        """sources: {display name: path}; notes: NOTES dict."""
        self.paths = dict(sources)
        self.src = {k: open(v, encoding="utf-8").read().split("\n") for k, v in sources.items()}
        self.notes = notes

    def _definitions(self, key, rx):
        """(line index, match) of every definition in source `key` whose first line matches rx."""
        lines = self.src[key]
        if _lang(key) in ("py", "go", "rs"):   # the def, func or fn keyword already tells it from a call
            return [(i, m) for i, m in enumerate(map(rx.match, lines)) if m]
        code = _blank(lines)
        return [(i, m) for i, m in enumerate(map(rx.match, code))
                if m and (m[0].endswith("=") or _has_body("\n".join(code[i:])))]   # = is const f = ...

    def _find(self, name, src):
        for key in ([src] if src else list(self.src)):
            lang, lines = _lang(key), self.src[key]
            for i, _ in self._definitions(key, _def_regex(lang, name)):
                return key, i, _indent_end(lines, i) if lang == "py" else _brace_end(lines, i)
        raise SystemExit(f"missing function {name}" + (f" in {src}" if src else ""))

    def fn(self, name, src=None, with_notes=True):
        """Whole function `name`, with its IDEA header and end-of-line notes."""
        key, i, end = self._find(name, src)
        lines = self.src[key]
        # keep decorators / annotations directly above (Python @, Java @, Rust #[)
        while i > 0 and re.match(r"^\s*(@|#\[)", lines[i - 1]):
            i -= 1
        body = lines[i:end + 1]
        lang = _lang(key)
        c = COMMENT.get(lang)
        idea, marks = self.notes.get(name, ("", [])) if with_notes else ("", [])
        k = 0
        for sub, note in marks:
            while k < len(body) and sub not in body[k]:
                k += 1
            if k == len(body):
                raise SystemExit(f"{name}: no line containing {sub!r} (after previous note)")
            body[k] += f"  {c} {note}" if c else f"  /* {note} */"
            k += 1
        head = self._header(name, key, i + 1, idea, c)
        return "\n".join(head + body) + "\n"

    @staticmethod
    def _header(name, key, line, idea, c):
        if c:
            out = [f"{c} ---- {name}  ({key}:{line})"]
            out += [f"{c} IDEA {l}" if n == 0 else f"{c}      {l}" for n, l in enumerate(idea.split("\n"))] if idea else []
            return out
        out = [f"/* ---- {name}  ({key}:{line})"]
        if idea:
            out += [(" * IDEA " if n == 0 else " *      ") + l for n, l in enumerate(idea.split("\n"))]
        out[-1] += " */"
        return out

    def typedef(self, name, src):
        """Verbatim type named `name`: Go `type X struct {..}` / `type X int`, C `struct X {..};`."""
        lines = self.src[src]
        rx = re.compile(rf"^\s*(type\s+{re.escape(name)}\b|(typedef\s+)?struct\s+{re.escape(name)}\s*\{{)")
        for i, ln in enumerate(lines):
            if rx.match(ln):
                end = _brace_end(lines, i) if "{" in ln else i
                if lines[end].rstrip().endswith("}") and end + 1 < len(lines) and lines[end + 1].strip() == ";":
                    end += 1
                return "\n".join(lines[i:end + 1]) + "\n"
        raise SystemExit(f"missing type {name} in {src}")

    def block(self, pattern, src):
        """Verbatim text of the first regex match in `src` (ops tables, structs, configs)."""
        m = re.search(pattern, "\n".join(self.src[src]), re.S | re.M)
        if not m:
            raise SystemExit(f"no match for {pattern!r} in {src}")
        return m.group(0) + "\n"

    def defined(self, src):
        """Names of top-level functions defined in `src` (best effort, for coverage)."""
        pat = {
            "py": r"^\s*(?:async\s+)?def\s+(\w+)\s*\(",
            "go": r"^func\s+(?:\([^)]*\)\s*)?(\w+)\s*[\[(]",
            "rs": r"^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)",
        }.get(_lang(src), r"^[A-Za-z_][\w \*&<>:,]*?\b(\w+)\s*\([^;]*$")
        skip = {"if", "for", "while", "switch", "return", "sizeof", "catch", "module_init",
                "module_exit", "MODULE_LICENSE", "MODULE_AUTHOR", "MODULE_DESCRIPTION"}
        return [m[1] for _, m in self._definitions(src, re.compile(pat)) if m[1] not in skip]

    def check_coverage(self, srcs=None, ignore=()):
        """Fail if a defined function has no notes (catches code added after notes were written)."""
        missing = [f"{s}:{n}" for s in (srcs or self.src) for n in self.defined(s)
                   if n not in self.notes and n not in ignore]
        if missing:
            raise SystemExit("no notes for: " + ", ".join(missing))
