"""Command-line interface.

Exit codes:
    0  no problems (or only problems below the --fail-on threshold)
    1  broken links found (or warnings, with --fail-on warning)
    2  usage or configuration error
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

from linksentry import __version__
from linksentry.checker import run_check
from linksentry.config import FAIL_ON_CHOICES, Config, ConfigError, load_config
from linksentry.models import Report
from linksentry.report import (
    github_annotations,
    make_console,
    render_json,
    render_text,
)

EXIT_OK = 0
EXIT_BROKEN = 1
EXIT_USAGE = 2


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> None:  # pragma: no cover - argparse already exits 2
        self.print_usage(sys.stderr)
        self.exit(EXIT_USAGE, f"{self.prog}: error: {message}\n")


def _status_list(value: str) -> list[int]:
    try:
        return [int(v) for v in value.split(",") if v.strip()]
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"invalid status code list: {value!r}") from exc


def _positive_float(value: str) -> float:
    try:
        f = float(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"not a number: {value!r}") from exc
    if f <= 0:
        raise argparse.ArgumentTypeError("must be greater than 0")
    return f


def _non_negative_int(value: str) -> int:
    try:
        i = int(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"not an integer: {value!r}") from exc
    if i < 0:
        raise argparse.ArgumentTypeError("must be >= 0")
    return i


def _positive_int(value: str) -> int:
    i = _non_negative_int(value)
    if i < 1:
        raise argparse.ArgumentTypeError("must be >= 1")
    return i


def build_parser() -> argparse.ArgumentParser:
    p = _Parser(
        prog="linksentry",
        description=(
            "Check links in Markdown documentation: external URLs, local files and heading anchors."
        ),
        epilog="Exit codes: 0 = ok, 1 = broken links found, 2 = usage/config error.",
    )
    p.add_argument(
        "paths",
        nargs="*",
        type=Path,
        default=None,
        help="files or directories to check (default: current directory)",
    )
    p.add_argument("-V", "--version", action="version", version=f"%(prog)s {__version__}")

    sel = p.add_argument_group("file selection")
    sel.add_argument(
        "--include",
        action="append",
        metavar="GLOB",
        help="glob of files to check; replaces the default **/*.md, **/*.markdown (repeatable)",
    )
    sel.add_argument(
        "--exclude", action="append", metavar="GLOB", default=[], help="glob to skip (repeatable)"
    )
    sel.add_argument(
        "--no-default-excludes",
        action="store_true",
        help="also scan .git, node_modules, .venv and similar directories",
    )
    sel.add_argument(
        "--root",
        type=Path,
        help="project root: resolves /absolute links and is where config is looked up "
        "(default: current directory)",
    )

    chk = p.add_argument_group("checking")
    chk.add_argument("--offline", action="store_true", help="skip external http(s) checks")
    chk.add_argument("--no-anchors", action="store_true", help="do not check #anchors")
    chk.add_argument(
        "--ignore-url",
        action="append",
        metavar="REGEX",
        default=[],
        help="ignore links whose target matches this regex (repeatable)",
    )
    chk.add_argument("--timeout", type=_positive_float, help="per-request timeout in seconds")
    chk.add_argument("--retries", type=_non_negative_int, help="retries for transient failures")
    chk.add_argument("--concurrency", type=_positive_int, help="max parallel requests")
    chk.add_argument("--max-per-host", type=_positive_int, help="max parallel requests per host")
    chk.add_argument(
        "--accept-status",
        type=_status_list,
        action="append",
        metavar="CODES",
        default=[],
        help="extra HTTP status codes treated as OK, comma separated (e.g. 403,999)",
    )

    out = p.add_argument_group("output")
    out.add_argument("-f", "--format", choices=("text", "json"), default="text")
    out.add_argument("-o", "--output", type=Path, help="write the report to this file")
    out.add_argument(
        "-v", "--verbose", action="store_true", help="list every link, not only problems"
    )
    color = out.add_mutually_exclusive_group()
    color.add_argument("--color", dest="color", action="store_true", default=None)
    color.add_argument("--no-color", dest="color", action="store_false")
    out.add_argument(
        "--github-annotations",
        action="store_true",
        help="emit ::error/::warning workflow commands for GitHub Actions",
    )

    pol = p.add_argument_group("policy & config")
    pol.add_argument(
        "--fail-on",
        choices=FAIL_ON_CHOICES,
        help="exit 1 on broken links (default), on broken links or warnings, or never",
    )
    pol.add_argument("--strict", action="store_true", help="shorthand for --fail-on warning")
    cfg = pol.add_mutually_exclusive_group()
    cfg.add_argument("-c", "--config", type=Path, help="path to .linksentry.toml or pyproject.toml")
    cfg.add_argument("--no-config", action="store_true", help="ignore config files")
    return p


def _merge(cfg: Config, args: argparse.Namespace) -> Config:
    if args.include:
        cfg.include = list(args.include)
    cfg.exclude.extend(args.exclude)
    if args.no_default_excludes:
        cfg.use_default_excludes = False
    if args.offline:
        cfg.check_external = False
    if args.no_anchors:
        cfg.check_anchors = False
    cfg.ignore_urls.extend(args.ignore_url)
    for name in ("timeout", "retries", "concurrency", "max_per_host"):
        value = getattr(args, name)
        if value is not None:
            setattr(cfg, name, value)
    for codes in args.accept_status:
        cfg.accepted_status.extend(codes)
    if args.fail_on:
        cfg.fail_on = args.fail_on
    if args.strict:
        cfg.fail_on = "warning"
    cfg.validate()
    return cfg


def exit_code_for(report: Report, fail_on: str) -> int:
    if fail_on == "never":
        return EXIT_OK
    if report.broken:
        return EXIT_BROKEN
    if fail_on == "warning" and report.warnings:
        return EXIT_BROKEN
    return EXIT_OK


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    root = (args.root or Path.cwd()).resolve()
    paths: list[Path] = args.paths or [Path(".")]

    try:
        if not root.is_dir():
            raise ConfigError(f"--root is not a directory: {root}")
        cfg = Config() if args.no_config else load_config(args.config, root)
        cfg = _merge(cfg, args)
        report = run_check(paths, cfg, root)
    except ConfigError as exc:
        print(f"linksentry: error: {exc}", file=sys.stderr)
        return EXIT_USAGE
    except KeyboardInterrupt:
        print("linksentry: interrupted", file=sys.stderr)
        return 130

    if args.github_annotations:
        # Keep stdout valid JSON when the JSON report goes to stdout.
        stream = sys.stderr if args.format == "json" and not args.output else sys.stdout
        for line in github_annotations(report):
            print(line, file=stream)
        stream.flush()

    if args.format == "json":
        payload = render_json(report)
        if args.output:
            _write(args.output, payload)
        else:
            sys.stdout.write(payload)
    elif args.output:
        with _open(args.output) as fh:
            render_text(report, make_console(fh, color=False), verbose=args.verbose)
    else:
        render_text(report, make_console(None, color=args.color), verbose=args.verbose)

    if args.output:
        print(f"linksentry: report written to {args.output}", file=sys.stderr)
        if args.format == "json":
            render_text(report, make_console(sys.stderr, color=args.color), verbose=False)
    return exit_code_for(report, cfg.fail_on)


def _open(path: Path):
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        return path.open("w", encoding="utf-8")
    except OSError as exc:
        print(f"linksentry: error: cannot write {path}: {exc}", file=sys.stderr)
        raise SystemExit(EXIT_USAGE) from exc


def _write(path: Path, payload: str) -> None:
    with _open(path) as fh:
        fh.write(payload)


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())
