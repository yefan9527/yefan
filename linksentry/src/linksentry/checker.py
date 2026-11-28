"""Orchestrates discovery, parsing, local checks and external checks."""

from __future__ import annotations

import time
from collections.abc import Sequence
from pathlib import Path
from urllib.parse import unquote

import httpx

from linksentry.config import Config
from linksentry.discovery import discover_files
from linksentry.http import HttpChecker, normalize_url
from linksentry.markdown import ParsedDocument, collect_anchors, parse_file
from linksentry.models import CheckResult, Link, LinkKind, Report, Status

MARKDOWN_SUFFIXES = {".md", ".markdown", ".mdown", ".mkd", ".mdx"}


def _anchor_matches(fragment: str, anchors: set[str]) -> bool:
    """GitHub-compatible anchor lookup (URL-decoded, ``user-content-`` tolerant)."""
    if fragment == "" or fragment.lower() == "top":
        return True
    candidates = {fragment, unquote(fragment)}
    for c in list(candidates):
        if c.startswith("user-content-"):
            candidates.add(c[len("user-content-") :])
        candidates.add(c.lower())
    return any(c in anchors for c in candidates)


class LocalChecker:
    """Checks relative file links and heading anchors against the file system."""

    def __init__(self, root: Path, check_anchors: bool = True) -> None:
        self.root = root
        self.check_anchors = check_anchors
        self._anchor_cache: dict[Path, set[str]] = {}

    def register(self, doc: ParsedDocument) -> None:
        self._anchor_cache[doc.path.resolve()] = doc.anchors

    def anchors_for(self, path: Path) -> set[str]:
        key = path.resolve()
        if key not in self._anchor_cache:
            text = path.read_text(encoding="utf-8", errors="replace")
            self._anchor_cache[key] = collect_anchors(text)
        return self._anchor_cache[key]

    def _result(self, link: Link, status: Status, reason: str, message: str) -> CheckResult:
        return CheckResult(link=link, status=status, reason=reason, message=message)

    def check(self, link: Link) -> CheckResult:
        if link.kind is LinkKind.REFERENCE:
            return self._result(
                link,
                Status.BROKEN,
                "undefined_reference",
                f"reference link label {link.target} has no definition",
            )
        if link.kind is LinkKind.ANCHOR:
            fragment = link.target[1:]
            if not self.check_anchors:
                return self._result(
                    link, Status.SKIPPED, "anchors_disabled", "anchor check disabled"
                )
            if _anchor_matches(fragment, self.anchors_for(link.file)):
                return self._result(link, Status.OK, "anchor_found", "anchor exists")
            return self._result(
                link, Status.BROKEN, "anchor_not_found", f"no heading or anchor '#{fragment}'"
            )

        # LinkKind.LOCAL
        target = link.target
        path_part, _, fragment = target.partition("#")
        path_part = path_part.split("?", 1)[0]
        path_part = unquote(path_part)
        if path_part.startswith("/"):
            resolved = self.root / path_part.lstrip("/")
        else:
            resolved = link.file.parent / path_part
        if not resolved.exists():
            return self._result(
                link, Status.BROKEN, "file_not_found", f"file not found: {path_part}"
            )
        checks_anchor = (
            fragment
            and self.check_anchors
            and resolved.is_file()
            and resolved.suffix.lower() in MARKDOWN_SUFFIXES
        )
        if checks_anchor:
            if not _anchor_matches(fragment, self.anchors_for(resolved)):
                return self._result(
                    link,
                    Status.BROKEN,
                    "anchor_not_found",
                    f"no heading or anchor '#{fragment}' in {path_part}",
                )
            return self._result(link, Status.OK, "anchor_found", "file and anchor exist")
        return self._result(link, Status.OK, "file_found", "file exists")


def run_check(
    paths: Sequence[Path],
    config: Config,
    root: Path,
    transport: httpx.AsyncBaseTransport | None = None,
) -> Report:
    """Check every link in the Markdown files under ``paths`` and build a report."""
    started = time.perf_counter()
    files = discover_files(paths, root, config.include, config.exclude, config.use_default_excludes)
    local = LocalChecker(root, check_anchors=config.check_anchors)
    docs = []
    for f in files:
        doc = parse_file(f)
        local.register(doc)
        docs.append(doc)

    results: list[CheckResult] = []
    external: list[Link] = []
    for doc in docs:
        for link in doc.links:
            if link.disabled:
                results.append(
                    CheckResult(link, Status.IGNORED, "inline_disable", "disabled by comment")
                )
            elif config.is_ignored(link.target):
                results.append(
                    CheckResult(link, Status.IGNORED, "ignore_rule", "matched an ignore rule")
                )
            elif link.kind is LinkKind.OTHER:
                scheme = link.target.split(":", 1)[0].lower()
                results.append(
                    CheckResult(
                        link, Status.SKIPPED, "unsupported_scheme", f"'{scheme}:' is not checked"
                    )
                )
            elif link.kind is LinkKind.EXTERNAL:
                if config.check_external:
                    external.append(link)
                else:
                    results.append(
                        CheckResult(link, Status.SKIPPED, "offline", "offline mode: not checked")
                    )
            else:
                results.append(local.check(link))

    unique = {normalize_url(link.target) for link in external}
    if external:
        checker = HttpChecker(config, transport=transport)
        outcomes = checker.check(link.target for link in external)
        for link in external:
            o = outcomes[normalize_url(link.target)]
            results.append(
                CheckResult(
                    link,
                    o.status,
                    o.reason,
                    o.message,
                    http_status=o.http_status,
                    final_url=o.final_url,
                )
            )

    results.sort(key=lambda r: (r.link.file.as_posix(), r.link.line, r.link.column))
    return Report(
        results=results,
        files=files,
        root=root,
        unique_urls=len(unique),
        duration=time.perf_counter() - started,
        offline=not config.check_external,
    )
