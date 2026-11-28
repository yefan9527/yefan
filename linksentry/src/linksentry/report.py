"""Terminal, JSON and GitHub Actions annotation output."""

from __future__ import annotations

import json
import os
from datetime import UTC, datetime
from itertools import groupby
from pathlib import Path
from typing import IO, Any

from rich.console import Console
from rich.markup import escape

from linksentry import __version__
from linksentry.models import CheckResult, Report, Status

JSON_SCHEMA_VERSION = 1

_STYLE = {
    Status.OK: ("ok", "green"),
    Status.BROKEN: ("broken", "bold red"),
    Status.WARNING: ("warning", "yellow"),
    Status.IGNORED: ("ignored", "dim"),
    Status.SKIPPED: ("skipped", "dim"),
}


def display_path(path: Path, base: Path | None = None) -> str:
    """Path relative to ``base`` (default: cwd) when possible, POSIX separators."""
    base = base or Path.cwd()
    try:
        return path.resolve().relative_to(base.resolve()).as_posix()
    except ValueError:
        return path.as_posix()


def make_console(file: IO[str] | None, color: bool | None) -> Console:
    """``color=None`` auto-detects (TTY and NO_COLOR/FORCE_COLOR aware)."""
    kwargs: dict[str, Any] = {"file": file, "highlight": False, "soft_wrap": True}
    if color is True:
        kwargs["force_terminal"] = True
    elif color is False:
        kwargs["no_color"] = True
        kwargs["force_terminal"] = False
        kwargs["color_system"] = None
    return Console(**kwargs)


def render_text(report: Report, console: Console, verbose: bool = False) -> None:
    """Human-readable report grouped by file, with line:column positions."""
    shown = [r for r in report.results if verbose or r.status in (Status.BROKEN, Status.WARNING)]
    for file, group in groupby(shown, key=lambda r: r.link.file):
        console.print(f"[bold underline]{escape(display_path(file))}[/]")
        for r in group:
            label, style = _STYLE[r.status]
            pos = f"{r.link.line}:{r.link.column}"
            detail = r.message
            if r.final_url and r.status is Status.OK:
                detail += f" -> {r.final_url}"
            console.print(
                f"  [dim]{pos:>7}[/]  [{style}]{label:<8}[/] {escape(r.link.target)}"
                f"  [dim]{escape(detail)}[/]"
            )
        console.print()

    c = report.counts
    links = len(report.results)
    parts = [
        f"[green]{c['ok']} ok[/]",
        f"[{'bold red' if c['broken'] else 'green'}]{c['broken']} broken[/]",
        f"[{'yellow' if c['warning'] else 'green'}]{c['warning']} warning[/]",
    ]
    if c["ignored"]:
        parts.append(f"[dim]{c['ignored']} ignored[/]")
    if c["skipped"]:
        parts.append(f"[dim]{c['skipped']} skipped[/]")
    files = len(report.files)
    console.print(
        f"Checked {links} link{'s' if links != 1 else ''} in {files} file"
        f"{'s' if files != 1 else ''} ({report.unique_urls} unique URL"
        f"{'s' if report.unique_urls != 1 else ''}"
        f"{', offline' if report.offline else ''}) in {report.duration:.2f}s: " + ", ".join(parts)
    )
    if not shown and not verbose and report.results:
        console.print("[green]All links are fine.[/]")


def result_to_dict(r: CheckResult, base: Path | None = None) -> dict[str, Any]:
    return {
        "file": display_path(r.link.file, base),
        "line": r.link.line,
        "column": r.link.column,
        "target": r.link.target,
        "kind": r.link.kind.value,
        "source": r.link.source,
        "status": r.status.value,
        "reason": r.reason,
        "message": r.message,
        "http_status": r.http_status,
        "final_url": r.final_url,
    }


def report_to_dict(report: Report, base: Path | None = None) -> dict[str, Any]:
    return {
        "schema_version": JSON_SCHEMA_VERSION,
        "tool": "linksentry",
        "version": __version__,
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "summary": {
            "files": len(report.files),
            "links": len(report.results),
            "unique_urls": report.unique_urls,
            "ok": report.counts["ok"],
            "broken": report.counts["broken"],
            "warning": report.counts["warning"],
            "ignored": report.counts["ignored"],
            "skipped": report.counts["skipped"],
            "offline": report.offline,
            "duration_seconds": round(report.duration, 3),
        },
        "files": [display_path(f, base) for f in report.files],
        "results": [result_to_dict(r, base) for r in report.results],
    }


def render_json(report: Report, base: Path | None = None) -> str:
    return json.dumps(report_to_dict(report, base), indent=2, ensure_ascii=False) + "\n"


def _escape_data(value: str) -> str:
    return value.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")


def _escape_property(value: str) -> str:
    return _escape_data(value).replace(":", "%3A").replace(",", "%2C")


def github_annotations(report: Report, base: Path | None = None) -> list[str]:
    """GitHub Actions workflow commands (``::error``/``::warning``) for problems."""
    lines = []
    for r in report.results:
        if r.status is Status.BROKEN:
            level = "error"
        elif r.status is Status.WARNING:
            level = "warning"
        else:
            continue
        props = ",".join(
            [
                f"file={_escape_property(display_path(r.link.file, base))}",
                f"line={r.link.line}",
                f"col={r.link.column}",
                f"title={_escape_property('LinkSentry: ' + r.status.value + ' link')}",
            ]
        )
        lines.append(f"::{level} {props}::{_escape_data(r.link.target + ' - ' + r.message)}")
    return lines


def running_in_github_actions() -> bool:
    return os.environ.get("GITHUB_ACTIONS") == "true"
