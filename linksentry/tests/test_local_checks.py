"""Local file and anchor checks, run through the full pipeline in offline mode."""

from pathlib import Path

from linksentry.checker import run_check
from linksentry.config import Config
from linksentry.models import Status


def check(root: Path, **overrides) -> dict[str, tuple[Status, str]]:
    cfg = Config(check_external=False, **overrides)
    cfg.validate()
    report = run_check([root], cfg, root)
    return {f"{r.link.file.name}:{r.link.target}": (r.status, r.reason) for r in report.results}


def test_existing_files_images_and_directories_are_ok(make_docs):
    root = make_docs(
        {
            "README.md": "[guide](docs/guide.md) ![logo](docs/img/logo.png) [docs](docs/)\n",
            "docs/guide.md": "# Guide\n[up](../README.md)\n",
            "docs/img/logo.png": "png",
        }
    )
    res = check(root)
    assert all(status is Status.OK for status, _ in res.values()), res
    assert len(res) == 4


def test_missing_local_file_is_broken(make_docs):
    root = make_docs({"README.md": "[old](docs/removed.md)\n![x](img/missing.png)\n"})
    res = check(root)
    assert res["README.md:docs/removed.md"] == (Status.BROKEN, "file_not_found")
    assert res["README.md:img/missing.png"] == (Status.BROKEN, "file_not_found")


def test_url_encoded_paths_and_root_relative_links(make_docs):
    root = make_docs(
        {
            "docs/sub/page.md": "[a](my%20notes.md) [b](/docs/top.md) [c](</docs/nope.md>)\n",
            "docs/sub/my notes.md": "# Notes\n",
            "docs/top.md": "# Top\n",
        }
    )
    res = check(root)
    assert res["page.md:my%20notes.md"][0] is Status.OK
    assert res["page.md:/docs/top.md"][0] is Status.OK
    assert res["page.md:/docs/nope.md"] == (Status.BROKEN, "file_not_found")


def test_same_document_anchors_valid_and_invalid(make_docs):
    root = make_docs(
        {
            "README.md": """\
                # Project Title

                ## Install & Setup

                Jump to [setup](#install--setup), [top](#project-title), [empty](#),
                [case](#Install--Setup) or [bogus](#does-not-exist).
                """
        }
    )
    res = check(root)
    assert res["README.md:#install--setup"][0] is Status.OK
    assert res["README.md:#project-title"][0] is Status.OK
    assert res["README.md:#"][0] is Status.OK
    assert res["README.md:#Install--Setup"][0] is Status.OK
    assert res["README.md:#does-not-exist"] == (Status.BROKEN, "anchor_not_found")


def test_cross_file_anchors(make_docs):
    root = make_docs(
        {
            "README.md": (
                "[ok](docs/api.md#endpoints) [bad](docs/api.md#auth) [code](src/x.py#L10)\n"
            ),
            "docs/api.md": "# API\n\n## Endpoints\n",
            "src/x.py": "print('hi')\n",
        }
    )
    res = check(root)
    assert res["README.md:docs/api.md#endpoints"][0] is Status.OK
    assert res["README.md:docs/api.md#auth"] == (Status.BROKEN, "anchor_not_found")
    # anchors into non-Markdown files (e.g. GitHub line anchors) are not validated
    assert res["README.md:src/x.py#L10"][0] is Status.OK


def test_cross_file_anchor_into_excluded_file_still_resolves(make_docs):
    root = make_docs(
        {
            "README.md": "[ref](vendor/lib.md#usage)\n",
            "vendor/lib.md": "# Lib\n## Usage\n[broken](nowhere.md)\n",
        }
    )
    res = check(root, exclude=["vendor"])
    assert res == {"README.md:vendor/lib.md#usage": (Status.OK, "anchor_found")}


def test_duplicate_headings_and_explicit_anchors(make_docs):
    root = make_docs(
        {
            "README.md": """\
                ## Example
                ## Example
                ## Example
                <a name="legacy-anchor"></a>
                <h3 id="html-heading">HTML</h3>

                [first](#example) [second](#example-1) [third](#example-2)
                [fourth](#example-3) [named](#legacy-anchor) [id](#html-heading)
                [prefixed](#user-content-example-1)
                """
        }
    )
    res = check(root)
    for anchor in ("example", "example-1", "example-2", "legacy-anchor", "html-heading"):
        assert res[f"README.md:#{anchor}"][0] is Status.OK, anchor
    assert res["README.md:#user-content-example-1"][0] is Status.OK
    assert res["README.md:#example-3"] == (Status.BROKEN, "anchor_not_found")


def test_undefined_reference_is_broken_and_no_anchors_flag(make_docs):
    root = make_docs({"README.md": "[x][missing]\n[y](#nowhere)\n"})
    res = check(root, check_anchors=False)
    assert res["README.md:[missing]"] == (Status.BROKEN, "undefined_reference")
    assert res["README.md:#nowhere"] == (Status.SKIPPED, "anchors_disabled")
