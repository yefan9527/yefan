from pathlib import Path

import pytest

from linksentry.checker import run_check
from linksentry.config import Config, ConfigError, find_config, load_config
from linksentry.discovery import discover_files, glob_match
from linksentry.models import Status


def test_linksentry_toml_is_loaded(tmp_path):
    (tmp_path / ".linksentry.toml").write_text(
        "timeout = 3\nretries = 0\nconcurrency = 4\naccepted_status = [403, 999]\n"
        'ignore_urls = ["^https://internal\\\\."]\nexclude = ["vendor/**"]\n'
    )
    cfg = load_config(search_dir=tmp_path)
    cfg.validate()
    assert cfg.timeout == 3.0
    assert cfg.retries == 0
    assert cfg.accepted_status == [403, 999]
    assert cfg.is_ignored("https://internal.corp/x")
    assert not cfg.is_ignored("https://example.com")
    assert cfg.source == tmp_path / ".linksentry.toml"


def test_pyproject_tool_section_and_precedence(tmp_path):
    (tmp_path / "pyproject.toml").write_text(
        '[project]\nname = "x"\n\n[tool.linksentry]\ntimeout = 7\noffline = true\n'
    )
    cfg = load_config(search_dir=tmp_path)
    assert cfg.timeout == 7.0
    assert cfg.check_external is False
    # .linksentry.toml wins over pyproject.toml
    (tmp_path / ".linksentry.toml").write_text("timeout = 2\n")
    assert find_config(tmp_path).name == ".linksentry.toml"
    assert load_config(search_dir=tmp_path).timeout == 2.0


def test_pyproject_without_section_is_not_a_config(tmp_path):
    (tmp_path / "pyproject.toml").write_text('[project]\nname = "x"\n')
    assert find_config(tmp_path) is None
    assert load_config(search_dir=tmp_path) == Config()


@pytest.mark.parametrize(
    "content",
    [
        "timeot = 3\n",  # typo -> unknown key
        'timeout = "fast"\n',  # wrong type
        "retries = true\n",  # bool is not an int here
        'ignore_urls = "not-a-list"\n',
        "accepted_status = ['200']\n",
        "this is not toml",
    ],
)
def test_invalid_config_raises(tmp_path, content):
    (tmp_path / ".linksentry.toml").write_text(content)
    with pytest.raises(ConfigError):
        load_config(search_dir=tmp_path)


def test_invalid_values_rejected_by_validate():
    for cfg in (Config(timeout=0), Config(concurrency=0), Config(ignore_urls=["("])):
        with pytest.raises(ConfigError):
            cfg.validate()


def test_ignore_rules_mark_links_ignored(make_docs):
    root = make_docs(
        {
            "README.md": "[a](https://internal.example.com/x) [b](private/notes.md) [c](gone.md)\n",
            ".linksentry.toml": 'ignore_urls = ["internal\\\\.example\\\\.com", "^private/"]\n',
        }
    )
    cfg = load_config(search_dir=root)
    cfg.check_external = False
    cfg.validate()
    report = run_check([root], cfg, root)
    by_target = {r.link.target: r for r in report.results}
    assert by_target["https://internal.example.com/x"].status is Status.IGNORED
    assert by_target["private/notes.md"].status is Status.IGNORED
    assert by_target["gone.md"].status is Status.BROKEN
    assert report.counts["ignored"] == 2


def test_discovery_globs_and_default_excludes(make_docs):
    root = make_docs(
        {
            "README.md": "x",
            "docs/a.md": "x",
            "docs/b.markdown": "x",
            "docs/notes.txt": "x",
            "docs/legacy/old.md": "x",
            "node_modules/pkg/README.md": "x",
            ".git/info.md": "x",
            "CHANGELOG.md": "x",
        }
    )
    rel = lambda files: sorted(p.relative_to(root).as_posix() for p in files)  # noqa: E731
    files = discover_files(
        [root], root, ["**/*.md", "**/*.markdown"], ["CHANGELOG.md", "docs/legacy"]
    )
    assert rel(files) == ["README.md", "docs/a.md", "docs/b.markdown"]
    everything = discover_files([root], root, ["**/*.md"], [], use_default_excludes=False)
    assert "node_modules/pkg/README.md" in rel(everything)
    assert ".git/info.md" in rel(everything)
    only_docs = discover_files([root], root, ["docs/*.md"], [])
    assert rel(only_docs) == ["docs/a.md"]


def test_discovery_missing_path_is_config_error(tmp_path):
    with pytest.raises(ConfigError):
        discover_files([tmp_path / "nope"], tmp_path, ["**/*.md"], [])


@pytest.mark.parametrize(
    ("path", "pattern", "expected"),
    [
        ("docs/a.md", "**/*.md", True),
        ("a.md", "**/*.md", True),
        ("docs/x/y.md", "docs/**", True),
        ("docs/x/y.md", "docs/*.md", False),
        ("pkg/vendor/x.md", "vendor", True),
        ("CHANGELOG.md", "changelog.md", False),
        ("docs/v1.md", "docs/v[0-9].md", True),
    ],
)
def test_glob_match(path, pattern, expected):
    assert glob_match(path, pattern) is expected


def test_explicit_config_path_must_exist(tmp_path):
    with pytest.raises(ConfigError):
        load_config(Path(tmp_path / "missing.toml"))
