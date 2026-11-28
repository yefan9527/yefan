"""Core data structures shared by the parser, checkers and reporters."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum
from pathlib import Path


class LinkKind(StrEnum):
    """Where a link points to."""

    EXTERNAL = "external"  # http:// or https://
    LOCAL = "local"  # relative/absolute file path, optionally with #anchor
    ANCHOR = "anchor"  # same-document #anchor
    REFERENCE = "reference"  # [text][label] usage whose label is undefined
    OTHER = "other"  # mailto:, tel:, ftp:, ... (not checked)


class Status(StrEnum):
    """Outcome category of a single link check."""

    OK = "ok"
    BROKEN = "broken"  # definitely broken: 404/410, missing file, missing anchor
    WARNING = "warning"  # unreachable / inconclusive: DNS, timeout, 429, 5xx
    IGNORED = "ignored"  # matched an ignore rule or an inline disable comment
    SKIPPED = "skipped"  # not checked: offline mode, unsupported scheme


@dataclass(frozen=True, slots=True)
class Link:
    """A link occurrence found in a Markdown file."""

    file: Path
    line: int  # 1-based
    column: int  # 1-based
    target: str  # the raw destination as written
    kind: LinkKind
    source: str  # syntax it came from: inline, image, reference-definition, autolink, ...
    disabled: bool = False  # inside a linksentry-disable region


@dataclass(slots=True)
class CheckResult:
    """The verdict for one link occurrence."""

    link: Link
    status: Status
    reason: str  # machine-readable reason code, e.g. "http_404", "file_not_found"
    message: str  # human-readable explanation
    http_status: int | None = None
    final_url: str | None = None


@dataclass(slots=True)
class UrlOutcome:
    """Cached outcome of checking one unique external URL."""

    status: Status
    reason: str
    message: str
    http_status: int | None = None
    final_url: str | None = None
    attempts: int = 1


@dataclass(slots=True)
class Report:
    """Everything a reporter needs."""

    results: list[CheckResult]
    files: list[Path]
    root: Path
    unique_urls: int
    duration: float
    offline: bool = False
    counts: dict[str, int] = field(default_factory=dict)

    def __post_init__(self) -> None:
        if not self.counts:
            self.counts = {s.value: 0 for s in Status}
            for r in self.results:
                self.counts[r.status.value] += 1

    @property
    def broken(self) -> int:
        return self.counts[Status.BROKEN.value]

    @property
    def warnings(self) -> int:
        return self.counts[Status.WARNING.value]
