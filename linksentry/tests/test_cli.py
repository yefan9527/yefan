"""End-to-end tests: run the real CLI in a subprocess."""

import json
import subprocess
import sys
from pathlib import Path

import pytest

from linksentry import __version__
from linksentry.cli import main


def run_cli(*args: str, cwd: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "linksentry", *args],
        cwd=cwd,
        capture_output=True,
        text=True,
        timeout=60,
    )


@pytest.fixture
def project(make_docs, server):
    return make_docs(
        {
            "README.md": f"""\
                # Demo

                - [guide](docs/guide.md#usage)
                - [site]({server.url("/ok")})
                - [moved]({server.url("/redirect")})
                """,
            "docs/guide.md": "# Guide\n\n## Usage\n\nBack to [readme](../README.md#demo).\n",
            "node_modules/dep/README.md": "[broken](nothing-here.md)\n",
        }
    )


def test_clean_project_exits_zero(project):
    proc = run_cli(".", cwd=project)
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "Checked 4 links in 2 files" in proc.stdout
    assert "All links are fine." in proc.stdout


def test_broken_links_exit_one_with_file_and_line(project, server):
    (project / "docs" / "broken.md").write_text(
        f"# Broken\n\n[gone]({server.url('/notfound')})\n[nofile](missing.md)\n"
    )
    proc = run_cli(cwd=project)
    assert proc.returncode == 1
    assert "docs/broken.md" in proc.stdout
    assert "3:8  broken" in proc.stdout
    assert "4:10  broken   missing.md" in proc.stdout
    assert "\x1b[" not in proc.stdout  # not a TTY -> no colour


def test_warnings_do_not_fail_unless_requested(project, closed_port):
    (project / "docs" / "flaky.md").write_text(f"[down](http://127.0.0.1:{closed_port}/)\n")
    base = ("--retries", "0")
    proc = run_cli(*base, cwd=project)
    assert proc.returncode == 0, proc.stdout
    assert "warning" in proc.stdout and "connection refused" in proc.stdout
    assert run_cli(*base, "--fail-on", "warning", cwd=project).returncode == 1
    assert run_cli(*base, "--strict", cwd=project).returncode == 1


def test_fail_on_never(project):
    (project / "x.md").write_text("[a](missing.md)\n")
    assert run_cli("--fail-on", "never", cwd=project).returncode == 0


def test_offline_skips_external(project, server):
    proc = run_cli("--offline", "-v", cwd=project)
    assert proc.returncode == 0
    assert "offline mode" in proc.stdout
    assert server.hits == {}


def test_json_output_file_and_github_annotations(project, server):
    (project / "bad.md").write_text(f"[x]({server.url('/gone')})\n")
    proc = run_cli(
        "--format", "json", "--output", "out/report.json", "--github-annotations", cwd=project
    )
    assert proc.returncode == 1
    data = json.loads((project / "out" / "report.json").read_text())
    assert data["summary"]["broken"] == 1
    assert data["summary"]["files"] == 3
    assert "::error file=bad.md,line=1,col=5," in proc.stdout
    assert "report written to out/report.json" in proc.stderr


def test_json_to_stdout_stays_parseable_with_annotations(project, server):
    (project / "bad.md").write_text("[x](nope.md)\n")
    proc = run_cli("-f", "json", "--offline", "--github-annotations", cwd=project)
    assert proc.returncode == 1
    data = json.loads(proc.stdout)
    assert data["summary"]["broken"] == 1
    assert proc.stderr.startswith("::error file=bad.md,line=1,col=5")


def test_config_file_ignore_and_exclude(project, server):
    (project / "docs" / "internal.md").write_text(f"[a]({server.url('/notfound')})\n")
    (project / "drafts").mkdir()
    (project / "drafts" / "wip.md").write_text("[b](missing.md)\n")
    (project / ".linksentry.toml").write_text(
        'ignore_urls = ["/notfound$"]\nexclude = ["drafts"]\n'
    )
    proc = run_cli("-v", cwd=project)
    assert proc.returncode == 0, proc.stdout
    assert "ignored" in proc.stdout
    assert "drafts" not in proc.stdout
    assert run_cli("--no-config", cwd=project).returncode == 1


@pytest.mark.parametrize(
    "args",
    [
        ("does-not-exist/",),
        ("--timeout", "0"),
        ("--format", "xml"),
        ("--config", "missing.toml"),
        ("--ignore-url", "(unclosed"),
    ],
)
def test_usage_errors_exit_two(project, args):
    proc = run_cli(*args, cwd=project)
    assert proc.returncode == 2
    assert "error" in proc.stderr


def test_bad_config_file_exits_two(project):
    (project / ".linksentry.toml").write_text("unknown_option = 1\n")
    proc = run_cli(cwd=project)
    assert proc.returncode == 2
    assert "unknown configuration key" in proc.stderr


def test_version_flag(capsys):
    with pytest.raises(SystemExit) as exc:
        main(["--version"])
    assert exc.value.code == 0
    assert capsys.readouterr().out.strip() == f"linksentry {__version__}"


def test_main_in_process(project, monkeypatch, capsys):
    monkeypatch.chdir(project)
    assert main(["--offline", "docs"]) == 0
    assert "Checked 1 link in 1 file" in capsys.readouterr().out
