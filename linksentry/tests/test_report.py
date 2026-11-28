import io
import json
from datetime import datetime
from pathlib import Path

from linksentry.checker import run_check
from linksentry.config import Config
from linksentry.models import CheckResult, Link, LinkKind, Report, Status
from linksentry.report import github_annotations, make_console, render_json, render_text

RESULT_FIELDS = {
    "file": str,
    "line": int,
    "column": int,
    "target": str,
    "kind": str,
    "source": str,
    "status": str,
    "reason": str,
    "message": str,
    "http_status": (int, type(None)),
    "final_url": (str, type(None)),
}
SUMMARY_FIELDS = {
    "files": int,
    "links": int,
    "unique_urls": int,
    "ok": int,
    "broken": int,
    "warning": int,
    "ignored": int,
    "skipped": int,
    "offline": bool,
    "duration_seconds": float,
}


def _sample_report(make_docs, server) -> Report:
    root = make_docs(
        {
            "README.md": (
                f"# Title\n[ok]({server.url('/ok')}) [bad]({server.url('/notfound')})\n"
                "[file](missing.md) [anchor](#title) [mail](mailto:x@y.z)\n"
            )
        }
    )
    cfg = Config(retries=0, timeout=5)
    cfg.validate()
    return run_check([root], cfg, root)


def test_json_report_schema(make_docs, server, monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    report = _sample_report(make_docs, server)
    data = json.loads(render_json(report))
    assert set(data) == {
        "schema_version",
        "tool",
        "version",
        "generated_at",
        "summary",
        "files",
        "results",
    }
    assert data["schema_version"] == 1
    assert data["tool"] == "linksentry"
    assert data["version"] == "1.0.0"
    assert datetime.fromisoformat(data["generated_at"]).tzinfo is not None
    assert set(data["summary"]) == set(SUMMARY_FIELDS)
    for key, typ in SUMMARY_FIELDS.items():
        assert isinstance(data["summary"][key], typ), key
    assert data["files"] == ["README.md"]
    assert len(data["results"]) == data["summary"]["links"] == 5
    for item in data["results"]:
        assert set(item) == set(RESULT_FIELDS)
        for key, typ in RESULT_FIELDS.items():
            assert isinstance(item[key], typ), (key, item)
        assert item["status"] in {s.value for s in Status}
        assert item["kind"] in {k.value for k in LinkKind}
    statuses = sorted(r["status"] for r in data["results"])
    assert statuses == ["broken", "broken", "ok", "ok", "skipped"]
    assert data["summary"]["broken"] == 2
    bad = next(r for r in data["results"] if r["target"].endswith("/notfound"))
    line2 = (Path(report.files[0]).read_text().splitlines())[1]
    expected_col = line2.index("http://", line2.index("[bad]")) + 1
    assert (bad["http_status"], bad["reason"], bad["line"], bad["column"]) == (
        404,
        "http_404",
        2,
        expected_col,
    )


def test_text_report_groups_by_file_with_line_numbers(make_docs, server, monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    report = _sample_report(make_docs, server)
    buf = io.StringIO()
    render_text(report, make_console(buf, color=False))
    out = buf.getvalue()
    assert "\x1b[" not in out  # no ANSI codes when colour is off
    assert out.startswith("README.md\n")
    line2 = report.files[0].read_text().splitlines()[1]
    col = line2.index("http://", line2.index("[bad]")) + 1
    assert f"2:{col}  broken" in out and "HTTP 404 Not Found" in out
    assert "3:8  broken   missing.md" in out
    assert "/ok" not in out  # OK links are hidden unless --verbose
    assert "Checked 5 links in 1 file (2 unique URLs)" in out
    assert "2 ok, 2 broken, 0 warning, 1 skipped" in out

    buf = io.StringIO()
    render_text(report, make_console(buf, color=True), verbose=True)
    coloured = buf.getvalue()
    assert "\x1b[" in coloured and "/ok" in coloured


def test_github_annotations_format_and_escaping(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    f = tmp_path / "docs" / "a,b.md"
    link = Link(f, 3, 7, "https://x.test/100%", LinkKind.EXTERNAL, "inline")
    results = [
        CheckResult(link, Status.BROKEN, "http_404", "HTTP 404 Not Found"),
        CheckResult(link, Status.WARNING, "timeout", "timed out\nagain"),
        CheckResult(link, Status.OK, "http_200", "HTTP 200"),
    ]
    report = Report(results=results, files=[f], root=tmp_path, unique_urls=1, duration=0.1)
    lines = github_annotations(report)
    assert lines == [
        "::error file=docs/a%2Cb.md,line=3,col=7,title=LinkSentry%3A broken link"
        "::https://x.test/100%25 - HTTP 404 Not Found",
        "::warning file=docs/a%2Cb.md,line=3,col=7,title=LinkSentry%3A warning link"
        "::https://x.test/100%25 - timed out%0Aagain",
    ]


def test_report_counts():
    link = Link(Path("a.md"), 1, 1, "x", LinkKind.LOCAL, "inline")
    report = Report(
        results=[
            CheckResult(link, Status.OK, "file_found", ""),
            CheckResult(link, Status.BROKEN, "file_not_found", ""),
            CheckResult(link, Status.WARNING, "timeout", ""),
        ],
        files=[Path("a.md")],
        root=Path("."),
        unique_urls=0,
        duration=0.0,
    )
    assert (report.broken, report.warnings, report.counts["ok"]) == (1, 1, 1)
