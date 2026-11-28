"""Find the Markdown files to check, honouring include/exclude globs."""

from __future__ import annotations

import os
import re
from collections.abc import Iterable, Sequence
from functools import lru_cache
from pathlib import Path, PurePosixPath

from linksentry.config import DEFAULT_EXCLUDED_DIRS, ConfigError


@lru_cache(maxsize=256)
def _glob_regex(pattern: str) -> re.Pattern[str]:
    """Translate a glob with ``**`` support into a regex matching POSIX relative paths."""
    pattern = pattern.strip().lstrip("/")
    if pattern.startswith("./"):
        pattern = pattern[2:]
    i, n = 0, len(pattern)
    out = []
    while i < n:
        ch = pattern[i]
        if pattern.startswith("**/", i):
            out.append("(?:.*/)?")
            i += 3
        elif pattern.startswith("**", i):
            out.append(".*")
            i += 2
        elif ch == "*":
            out.append("[^/]*")
            i += 1
        elif ch == "?":
            out.append("[^/]")
            i += 1
        elif ch == "[":
            end = pattern.find("]", i + 1)
            if end == -1:
                out.append(re.escape(ch))
                i += 1
            else:
                body = pattern[i + 1 : end]
                if body.startswith("!"):
                    body = "^" + body[1:]
                out.append(f"[{body}]")
                i = end + 1
        else:
            out.append(re.escape(ch))
            i += 1
    return re.compile("".join(out) + r"\Z")


def glob_match(rel_path: str, pattern: str) -> bool:
    """Match a POSIX relative path against a glob.

    Patterns without a ``/`` match the file name or any directory name at any depth
    (gitignore-style), e.g. ``CHANGELOG.md`` or ``vendor``. Patterns with a ``/`` are
    anchored at the project root; ``**`` crosses directory boundaries. A pattern that
    matches a directory excludes everything below it.
    """
    pattern = pattern.strip()
    if not pattern:
        return False
    pattern = pattern.rstrip("/")
    parts = PurePosixPath(rel_path).parts
    if "/" not in pattern:
        rx = _glob_regex(pattern)
        return any(rx.match(part) for part in parts)
    rx = _glob_regex(pattern)
    return any(rx.match("/".join(parts[:k])) for k in range(1, len(parts) + 1))


def _include_match(rel_path: str, patterns: Sequence[str]) -> bool:
    for pattern in patterns:
        p = pattern.strip()
        if "/" not in p:
            if _glob_regex(p).match(PurePosixPath(rel_path).name):
                return True
        elif _glob_regex(p).match(rel_path):
            return True
    return False


def _rel(path: Path, root: Path) -> str:
    try:
        return path.resolve().relative_to(root.resolve()).as_posix()
    except ValueError:
        return path.as_posix()


def discover_files(
    paths: Iterable[Path],
    root: Path,
    include: Sequence[str],
    exclude: Sequence[str],
    use_default_excludes: bool = True,
) -> list[Path]:
    """Return a sorted, de-duplicated list of files to check.

    Files passed explicitly are always checked unless excluded. Directories are walked
    recursively; well-known vendor/VCS directories are pruned unless
    ``use_default_excludes`` is False.
    """
    found: dict[Path, None] = {}
    for given in paths:
        if not given.exists():
            raise ConfigError(f"path does not exist: {given}")
        if given.is_file():
            if not any(glob_match(_rel(given, root), p) for p in exclude):
                found[given] = None
            continue
        base_rel_root = root if _is_within(given, root) else given
        for dirpath, dirnames, filenames in os.walk(given):
            current = Path(dirpath)
            kept = []
            for d in sorted(dirnames):
                if use_default_excludes and d in DEFAULT_EXCLUDED_DIRS:
                    continue
                rel_dir = _rel(current / d, base_rel_root)
                if any(glob_match(rel_dir, p) for p in exclude):
                    continue
                kept.append(d)
            dirnames[:] = kept
            for name in sorted(filenames):
                file_path = current / name
                rel = _rel(file_path, base_rel_root)
                if not _include_match(rel, include):
                    continue
                if any(glob_match(rel, p) for p in exclude):
                    continue
                found[file_path] = None
    return sorted(found, key=lambda p: p.as_posix())


def _is_within(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False
