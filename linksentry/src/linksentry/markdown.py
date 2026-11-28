"""Markdown link and anchor extraction.

This is a purpose-built scanner, not a full CommonMark renderer. It understands the
constructs that matter for link checking:

* fenced code blocks, indented code blocks, inline code spans, HTML comments and YAML
  front matter are ignored (their contents are never treated as links);
* inline links and images, including nested badges such as ``[![ci](img)](url)``;
* reference-style links (``[text][label]``) and their definitions (``[label]: url``);
* autolinks (``<https://...>``) and bare GFM-style URLs;
* ``<a href>``, ``<img src>`` and similar HTML tags embedded in Markdown;
* ATX and setext headings, slugified with GitHub's rules, plus explicit HTML
  ``id``/``name`` anchors.

Masking replaces ignored regions with spaces (keeping newlines) so that line and column
numbers stay exact.
"""

from __future__ import annotations

import html
import re
import unicodedata
from bisect import bisect_right
from dataclasses import dataclass, field
from pathlib import Path

from linksentry.models import Link, LinkKind

# --------------------------------------------------------------------------------------
# Masking helpers
# --------------------------------------------------------------------------------------

_FENCE_OPEN = re.compile(r"^(?P<prefix>[ \t>]*)(?P<fence>`{3,}|~{3,})(?P<info>.*)$")
_LIST_ITEM = re.compile(r"^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)")
_COMMENT = re.compile(r"<!--.*?-->", re.DOTALL)
_DIRECTIVE = re.compile(
    r"<!--\s*linksentry-(disable-next-line|disable-line|disable|enable)\s*-->", re.IGNORECASE
)


def _mask(chars: list[str], start: int, end: int) -> None:
    for i in range(start, end):
        if chars[i] != "\n":
            chars[i] = " "


def _line_offsets(text: str) -> list[int]:
    offsets = [0]
    for i, ch in enumerate(text):
        if ch == "\n":
            offsets.append(i + 1)
    return offsets


def _indent_width(line: str) -> int:
    width = 0
    for ch in line:
        if ch == " ":
            width += 1
        elif ch == "\t":
            width += 4 - (width % 4)
        else:
            break
    return width


def _mask_blocks(text: str) -> str:
    """Mask front matter, fenced/indented code blocks and HTML comments."""
    lines = text.split("\n")
    masked_lines = list(lines)

    # YAML front matter (only at the very top of the file).
    start = 0
    if lines and lines[0].strip() == "---":
        for j in range(1, len(lines)):
            if lines[j].strip() in ("---", "..."):
                for k in range(0, j + 1):
                    masked_lines[k] = ""
                start = j + 1
                break

    in_fence = False
    fence_char = ""
    fence_len = 0
    in_list = False
    prev_blank = True
    in_indented_code = False

    for i in range(start, len(lines)):
        line = lines[i]
        if in_fence:
            masked_lines[i] = ""
            stripped = line.lstrip(" \t>")
            if (
                stripped.startswith(fence_char * fence_len)
                and not stripped.strip(fence_char).strip()
            ):
                in_fence = False
            continue

        m = _FENCE_OPEN.match(line)
        if m and not (m.group("fence")[0] == "`" and "`" in m.group("info")):
            in_fence = True
            fence_char = m.group("fence")[0]
            fence_len = len(m.group("fence"))
            masked_lines[i] = ""
            in_indented_code = False
            prev_blank = False
            continue

        blank = not line.strip()
        indent = _indent_width(line)

        if blank:
            prev_blank = True
            continue

        if indent >= 4 and not in_list and (prev_blank or in_indented_code):
            masked_lines[i] = ""
            in_indented_code = True
            prev_blank = False
            continue

        in_indented_code = False
        if indent < 4:
            if _LIST_ITEM.match(line):
                in_list = True
            elif indent == 0 and prev_blank:
                in_list = False
        prev_blank = False

    # Pad masked lines back to their original length so offsets are preserved.
    padded = [
        ml if ml == orig else " " * len(orig) for ml, orig in zip(masked_lines, lines, strict=True)
    ]
    out = "\n".join(padded)

    chars = list(out)
    for cm in _COMMENT.finditer(out):
        _mask(chars, cm.start(), cm.end())
    return "".join(chars)


def _mask_code_spans(text: str) -> str:
    """Mask inline code spans (backtick runs matched by length)."""
    chars = list(text)
    i = 0
    n = len(text)
    while i < n:
        if text[i] != "`":
            i += 1
            continue
        j = i
        while j < n and text[j] == "`":
            j += 1
        run = j - i
        # find a closing run of exactly the same length, not crossing a blank line
        k = j
        closed = False
        while k < n:
            if text[k] == "`":
                m = k
                while m < n and text[m] == "`":
                    m += 1
                if m - k == run:
                    _mask(chars, i, m)
                    i = m
                    closed = True
                    break
                k = m
            elif text.startswith("\n\n", k) or text.startswith("\n \n", k):
                break
            else:
                k += 1
        if not closed:
            i = j
    return "".join(chars)


# --------------------------------------------------------------------------------------
# GitHub-style slugs
# --------------------------------------------------------------------------------------


def heading_plain_text(raw: str) -> str:
    """Approximate the rendered text of a heading the way GitHub sees it."""
    t = raw.strip()
    t = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", t)  # images -> alt text
    t = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", t)  # inline links -> text
    t = re.sub(r"\[([^\]]*)\]\[[^\]]*\]", r"\1", t)  # reference links -> text
    t = re.sub(r"<[^>]+>", "", t)  # HTML tags
    t = t.replace("`", "")
    t = re.sub(r"(?<![\w])_+|_+(?![\w])", "", t)  # _emphasis_ but keep snake_case
    t = html.unescape(t)
    return t.strip()


def github_slug(text: str) -> str:
    """Slugify like github-slugger: lowercase, drop punctuation/symbols, spaces to '-'."""
    out: list[str] = []
    for ch in text.strip().lower():
        if ch in "-_ " or unicodedata.category(ch)[0] in "LMN":
            out.append(ch)
    return "".join(out).replace(" ", "-")


class Slugger:
    """Stateful slugger that de-duplicates like GitHub (``foo``, ``foo-1``, ``foo-2``)."""

    def __init__(self) -> None:
        self._occurrences: dict[str, int] = {}

    def slug(self, heading: str) -> str:
        slug = github_slug(heading_plain_text(heading))
        original = slug
        while slug in self._occurrences:
            self._occurrences[original] += 1
            slug = f"{original}-{self._occurrences[original]}"
        self._occurrences[slug] = 0
        return slug


# --------------------------------------------------------------------------------------
# Extraction
# --------------------------------------------------------------------------------------

_ATX = re.compile(r"^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$")
_SETEXT = re.compile(r"^ {0,3}(=+|-+)[ \t]*$")
_REF_DEF = re.compile(
    r"^ {0,3}\[(?!\^)([^\]\n]+)\]:[ \t]*(?:\n[ \t]*)?(<[^>\n]*>|\S+)", re.MULTILINE
)
_REF_USE = re.compile(r"(?<![\]\\])\[(?!\^)((?:[^\[\]\n]|\[[^\[\]\n]*\])*)\]\[([^\[\]\n]*)\]")
_AUTOLINK = re.compile(r"<([A-Za-z][A-Za-z0-9+.\-]{1,31}:[^\s<>]*)>")
_HTML_TAG = re.compile(r"<([A-Za-z][A-Za-z0-9]*)\b([^>]*)>", re.DOTALL)
_URL_ATTR = re.compile(r"""\b(href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))""", re.I)
_ANCHOR_ATTR = re.compile(r"""\b(id|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))""", re.I)
_BARE_URL = re.compile(r"(?<![\w/@.:])https?://[^\s<>\"'`\[\]{}|\\^]+", re.I)
_SCHEME = re.compile(r"^([A-Za-z][A-Za-z0-9+.\-]*):")
_LINK_TAGS = {"a", "img", "source", "video", "audio", "iframe", "link", "embed", "track"}


def normalize_label(label: str) -> str:
    return " ".join(label.split()).casefold()


def classify_target(target: str) -> LinkKind:
    if target.startswith("#"):
        return LinkKind.ANCHOR
    if target.startswith("//"):
        return LinkKind.EXTERNAL
    m = _SCHEME.match(target)
    if m:
        scheme = m.group(1).lower()
        if scheme in ("http", "https"):
            return LinkKind.EXTERNAL
        if len(scheme) == 1:  # Windows drive letter, e.g. C:\docs
            return LinkKind.LOCAL
        return LinkKind.OTHER
    return LinkKind.LOCAL


@dataclass
class ParsedDocument:
    """Links and anchors extracted from one Markdown document."""

    path: Path
    links: list[Link] = field(default_factory=list)
    anchors: set[str] = field(default_factory=set)


def _parse_destination(text: str, pos: int) -> tuple[str, int, int] | None:
    """Parse ``(dest "title")`` starting just after '('. Return (dest, dest_start, end)."""
    n = len(text)
    i = pos
    while i < n and text[i] in " \t":
        i += 1
    if i < n and text[i] == "\n":
        i += 1
        while i < n and text[i] in " \t":
            i += 1
    if i >= n:
        return None
    if text[i] == "<":
        close = text.find(">", i + 1)
        if close == -1 or "\n" in text[i:close]:
            return None
        dest, dest_start, i = text[i + 1 : close], i + 1, close + 1
    else:
        dest_start = i
        depth = 0
        while i < n:
            ch = text[i]
            if ch in " \t\n":
                break
            if ch == "\\" and i + 1 < n:
                i += 2
                continue
            if ch == "(":
                depth += 1
            elif ch == ")":
                if depth == 0:
                    break
                depth -= 1
            i += 1
        dest = text[dest_start:i]
    # optional title
    while i < n and text[i] in " \t\n":
        i += 1
    if i < n and text[i] in "\"'(":
        closer = ")" if text[i] == "(" else text[i]
        end = text.find(closer, i + 1)
        if end == -1:
            return None
        i = end + 1
        while i < n and text[i] in " \t\n":
            i += 1
    if i < n and text[i] == ")":
        return dest, dest_start, i + 1
    return None


def _find_open_bracket(text: str, close: int) -> int | None:
    """Given the index of a ']' find its matching '[' (same paragraph)."""
    depth = 0
    i = close
    while i >= 0:
        ch = text[i]
        if ch == "]" and (i == 0 or text[i - 1] != "\\"):
            depth += 1
        elif ch == "[" and (i == 0 or text[i - 1] != "\\"):
            depth -= 1
            if depth == 0:
                return i
        elif ch == "\n" and i > 0 and text[i - 1] == "\n":
            return None
        i -= 1
    return None


def _disabled_lines(text: str, offsets: list[int]) -> set[int]:
    """Lines (1-based) switched off by ``<!-- linksentry-... -->`` directives."""
    disabled: set[int] = set()
    region_start: int | None = None
    total = len(offsets)
    for m in _DIRECTIVE.finditer(text):
        kind = m.group(1).lower()
        line = bisect_right(offsets, m.start())
        end_line = bisect_right(offsets, m.end() - 1)
        if kind == "disable-next-line":
            disabled.add(end_line + 1)
        elif kind == "disable-line":
            disabled.add(line)
        elif kind == "disable":
            region_start = line if region_start is None else region_start
        elif kind == "enable" and region_start is not None:
            disabled.update(range(region_start, line + 1))
            region_start = None
    if region_start is not None:
        disabled.update(range(region_start, total + 1))
    return disabled


def _collect_anchors(block_masked: str) -> set[str]:
    slugger = Slugger()
    anchors: set[str] = set()
    lines = block_masked.split("\n")
    for idx, line in enumerate(lines):
        m = _ATX.match(line)
        if m:
            heading = m.group(2) or ""
            if heading.strip():
                anchors.add(slugger.slug(heading))
            continue
        sm = _SETEXT.match(line)
        if sm and idx > 0:
            prev = lines[idx - 1]
            if (
                prev.strip()
                and _indent_width(prev) < 4
                and not _ATX.match(prev)
                and not _LIST_ITEM.match(prev)
                and not _SETEXT.match(prev)
                and not prev.lstrip().startswith(">")
            ):
                para = [prev.strip()]
                j = idx - 2
                while j >= 0 and lines[j].strip() and not _ATX.match(lines[j]):
                    if _SETEXT.match(lines[j]) or _LIST_ITEM.match(lines[j]):
                        break
                    para.insert(0, lines[j].strip())
                    j -= 1
                anchors.add(slugger.slug(" ".join(para)))
    for tag in _HTML_TAG.finditer(block_masked):
        for attr in _ANCHOR_ATTR.finditer(tag.group(2)):
            value = attr.group(2) or attr.group(3) or attr.group(4) or ""
            if value:
                anchors.add(value)
    return anchors


def parse_markdown(text: str, path: Path) -> ParsedDocument:
    """Extract every link occurrence and every anchor from Markdown ``text``."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    offsets = _line_offsets(text)
    disabled = _disabled_lines(text, offsets)
    block_masked = _mask_blocks(text)
    masked = _mask_code_spans(block_masked)
    doc = ParsedDocument(path=path)
    doc.anchors = _collect_anchors(block_masked)

    found: list[tuple[int, str, str]] = []  # (offset, target, source)
    consumed = list(masked)  # copy used to hide already-matched spans from the bare-URL pass

    # Reference definitions
    definitions: set[str] = set()
    for m in _REF_DEF.finditer(masked):
        dest = m.group(2)
        start = m.start(2)
        if dest.startswith("<") and dest.endswith(">"):
            dest, start = dest[1:-1], start + 1
        definitions.add(normalize_label(m.group(1)))
        found.append((start, dest, "reference-definition"))
        _mask(consumed, m.start(), m.end())

    # Inline links and images: anchor on every "](" occurrence.
    pos = 0
    while True:
        idx = masked.find("](", pos)
        if idx == -1:
            break
        pos = idx + 1
        open_idx = _find_open_bracket(masked, idx)
        if open_idx is None:
            continue
        parsed = _parse_destination(masked, idx + 2)
        if parsed is None:
            continue
        dest, dest_start, end = parsed
        is_image = open_idx > 0 and masked[open_idx - 1] == "!"
        span_start = open_idx - 1 if is_image else open_idx
        if dest.strip():
            found.append((dest_start, dest.strip(), "image" if is_image else "inline"))
        _mask(consumed, span_start, end)

    # Reference usages with undefined labels: [text][label] and [text][]
    for m in _REF_USE.finditer(masked):
        if masked[m.end() : m.end() + 1] in ("(", ":"):
            continue
        label = m.group(2) if m.group(2).strip() else m.group(1)
        if not label.strip():
            continue
        if normalize_label(label) not in definitions:
            found.append((m.start(), f"[{label}]", "reference-undefined"))
        _mask(consumed, m.start(), m.end())

    # Autolinks <scheme:...>
    for m in _AUTOLINK.finditer(masked):
        found.append((m.start(1), m.group(1), "autolink"))
        _mask(consumed, m.start(), m.end())

    # HTML tags
    for m in _HTML_TAG.finditer(masked):
        tag = m.group(1).lower()
        if tag in _LINK_TAGS:
            for attr in _URL_ATTR.finditer(m.group(2)):
                value = attr.group(2) if attr.group(2) is not None else attr.group(3)
                if value is None:
                    value = attr.group(4)
                group_index = (
                    2 if attr.group(2) is not None else 3 if attr.group(3) is not None else 4
                )
                value = html.unescape(value).strip()
                if value:
                    found.append((m.start(2) + attr.start(group_index), value, f"html-{tag}"))
        _mask(consumed, m.start(), m.end())

    # Bare URLs (GFM autolink extension)
    consumed_text = "".join(consumed)
    for m in _BARE_URL.finditer(consumed_text):
        url = m.group(0)
        url = url.rstrip(".,:;!?*_~'\"")
        while url.endswith(")") and url.count(")") > url.count("("):
            url = url[:-1].rstrip(".,:;!?*_~'\"")
        if url:
            found.append((m.start(), url, "bare"))

    for offset, target, source in sorted(found, key=lambda t: t[0]):
        line = bisect_right(offsets, offset)
        column = offset - offsets[line - 1] + 1
        kind = LinkKind.REFERENCE if source == "reference-undefined" else classify_target(target)
        doc.links.append(
            Link(
                file=path,
                line=line,
                column=column,
                target=target,
                kind=kind,
                source=source,
                disabled=line in disabled,
            )
        )
    return doc


def collect_anchors(text: str) -> set[str]:
    """All anchors (heading slugs + explicit HTML ids/names) defined by ``text``."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return _collect_anchors(_mask_blocks(text))


def parse_file(path: Path) -> ParsedDocument:
    text = path.read_text(encoding="utf-8", errors="replace")
    return parse_markdown(text, path)
