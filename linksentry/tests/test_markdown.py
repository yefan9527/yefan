from pathlib import Path

import pytest

from linksentry.markdown import (
    Slugger,
    classify_target,
    collect_anchors,
    github_slug,
    heading_plain_text,
    parse_markdown,
)
from linksentry.models import LinkKind


def targets(md: str) -> list[str]:
    return [link.target for link in parse_markdown(md, Path("doc.md")).links]


def test_inline_links_images_and_nested_badges():
    md = (
        'See [docs](docs/a.md "Title") and ![logo](img/logo.png).\n'
        "[![CI](https://img.shields.io/badge.svg)](https://github.com/o/r/actions)\n"
        "[wiki](https://en.wikipedia.org/wiki/Foo_(bar)) and [spaced](<my file.md>)\n"
    )
    links = parse_markdown(md, Path("doc.md")).links
    assert [(link.target, link.source) for link in links] == [
        ("docs/a.md", "inline"),
        ("img/logo.png", "image"),
        ("https://img.shields.io/badge.svg", "image"),
        ("https://github.com/o/r/actions", "inline"),
        ("https://en.wikipedia.org/wiki/Foo_(bar)", "inline"),
        ("my file.md", "inline"),
    ]


def test_reference_definitions_and_undefined_references():
    md = (
        "Use [the guide][guide], [Guide][] and [missing][nope].\n"
        "Footnote[^1] and a [shortcut] are not flagged.\n\n"
        '[guide]: https://example.com/guide "Guide"\n'
        "[^1]: a footnote\n"
    )
    links = parse_markdown(md, Path("doc.md")).links
    kinds = {(link.target, link.kind) for link in links}
    assert ("https://example.com/guide", LinkKind.EXTERNAL) in kinds
    assert ("[nope]", LinkKind.REFERENCE) in kinds
    assert not any(link.target in ("[guide]", "[Guide]", "[shortcut]") for link in links)


def test_autolinks_and_bare_urls_trim_punctuation():
    md = (
        "Visit <https://auto.example/x> or https://bare.example/path.\n"
        "(see https://paren.example/a_(b)) and email <mailto:me@example.com>\n"
    )
    assert targets(md) == [
        "https://auto.example/x",
        "https://bare.example/path",
        "https://paren.example/a_(b)",
        "mailto:me@example.com",
    ]


def test_html_tags_inside_markdown():
    md = '<p><a href="https://html.example/">x</a> <img alt="l" src=\'img/l.png\'></p>\n'
    links = parse_markdown(md, Path("doc.md")).links
    assert [(link.target, link.source) for link in links] == [
        ("https://html.example/", "html-a"),
        ("img/l.png", "html-img"),
    ]


def test_code_blocks_inline_code_comments_and_front_matter_are_skipped():
    md = (
        "---\nhomepage: https://front-matter.invalid\n---\n"
        "```bash\ncurl https://fenced.invalid\n```\n"
        "~~~~\n[x](https://tilde.invalid)\n~~~~\n\n"
        "    https://indented.invalid\n\n"
        "Inline `https://inline.invalid` and ``[a](b.md)`` stay quiet.\n"
        "<!-- [hidden](https://comment.invalid) -->\n"
        "Real: https://real.example\n"
    )
    assert targets(md) == ["https://real.example"]


def test_list_continuation_is_not_mistaken_for_indented_code():
    md = "- item one\n\n    continued [link](https://list.example)\n"
    assert targets(md) == ["https://list.example"]


def test_line_and_column_numbers_are_exact():
    md = "# Title\n\nsome text [a](https://a.example)\n\n  <https://b.example>\n"
    links = parse_markdown(md, Path("doc.md")).links
    assert [(link.line, link.column) for link in links] == [(3, 15), (5, 4)]


def test_disable_directives():
    md = (
        "<!-- linksentry-disable-next-line -->\n[a](https://a.invalid)\n"
        "[b](https://b.example)\n"
        "<!-- linksentry-disable -->\n[c](https://c.invalid)\n<!-- linksentry-enable -->\n"
        "[d](https://d.example)\n"
        "[e](https://e.invalid) <!-- linksentry-disable-line -->\n"
    )
    links = parse_markdown(md, Path("doc.md")).links
    assert {link.target: link.disabled for link in links} == {
        "https://a.invalid": True,
        "https://b.example": False,
        "https://c.invalid": True,
        "https://d.example": False,
        "https://e.invalid": True,
    }


@pytest.mark.parametrize(
    ("heading", "slug"),
    [
        ("Getting Started", "getting-started"),
        ("API Reference (v2)", "api-reference-v2"),
        ("What's new in 1.0?", "whats-new-in-10"),
        ("The `--fail-on` option", "the---fail-on-option"),
        ("Use [links](https://x.y) here", "use-links-here"),
        ("snake_case and _emphasis_", "snake_case-and-emphasis"),
        ("Héllo, Wörld! 🎉", "héllo-wörld-"),
        ("中文 标题", "中文-标题"),
        ("C++ & Rust", "c--rust"),
    ],
)
def test_github_slug_rules(heading, slug):
    assert github_slug(heading_plain_text(heading)) == slug


def test_duplicate_headings_get_numbered_slugs():
    s = Slugger()
    assert [s.slug("FAQ"), s.slug("FAQ"), s.slug("faq"), s.slug("FAQ-1")] == [
        "faq",
        "faq-1",
        "faq-2",
        "faq-1-1",
    ]


def test_collect_anchors_atx_setext_and_explicit():
    md = (
        "# Intro\n\nSetext Title\n============\n\nSub title\n---------\n\n"
        '<a name="custom-name"></a>\n<div id="custom-id"></div>\n'
        "## Intro\n\n```\n# not a heading\n```\n"
    )
    assert collect_anchors(md) == {
        "intro",
        "intro-1",
        "setext-title",
        "sub-title",
        "custom-name",
        "custom-id",
    }


@pytest.mark.parametrize(
    ("target", "kind"),
    [
        ("https://x.y", LinkKind.EXTERNAL),
        ("HTTP://X.Y", LinkKind.EXTERNAL),
        ("//cdn.example/x.js", LinkKind.EXTERNAL),
        ("#anchor", LinkKind.ANCHOR),
        ("docs/a.md#x", LinkKind.LOCAL),
        ("/abs/path.md", LinkKind.LOCAL),
        ("mailto:a@b.c", LinkKind.OTHER),
        ("ftp://files.example", LinkKind.OTHER),
    ],
)
def test_classify_target(target, kind):
    assert classify_target(target) is kind
