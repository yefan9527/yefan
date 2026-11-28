# Changelog

All notable changes to LinkSentry are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-11-28

First public release.

### Added

- Link extraction for inline links, images, nested badges, reference-style links and
  definitions, autolinks, bare URLs and `<a href>` / `<img src>` HTML inside Markdown.
  Fenced and indented code blocks, inline code, HTML comments and YAML front matter are
  skipped.
- External `http(s)` checks: `HEAD` first with a streaming `GET` fallback, redirects
  followed, retries with exponential back-off honouring `Retry-After`, global and
  per-host concurrency limits, URL de-duplication and caching.
- Result categories `ok`, `broken`, `warning`, `ignored`, `skipped`. Network failures
  (DNS, timeouts, refused/reset connections, TLS errors), `429`, `401/403` and `5xx`
  are warnings, not broken links.
- Local file and image checks, including URL-encoded and root-relative (`/docs/x.md`)
  paths.
- Heading anchor checks (`#anchor`, `other.md#anchor`) with GitHub slug rules,
  duplicate-heading suffixes (`-1`, `-2`), setext headings and explicit HTML `id` /
  `name` anchors. Undefined reference labels are reported.
- Recursive discovery with `include` / `exclude` globs (`**` supported); `.git`,
  `node_modules`, virtualenvs and tool caches are skipped by default.
- Terminal report grouped by file with `line:column`, coloured on a TTY;
  JSON report (`--format json`, `--output`); GitHub Actions annotations
  (`--github-annotations`).
- Configuration via `.linksentry.toml` or `[tool.linksentry]` in `pyproject.toml`,
  with strict validation of keys and types.
- Inline directives `<!-- linksentry-disable-next-line -->`,
  `<!-- linksentry-disable-line -->` and `<!-- linksentry-disable -->` ...
  `<!-- linksentry-enable -->`.
- Exit codes: `0` ok, `1` broken links (or warnings with `--fail-on warning` /
  `--strict`), `2` usage or configuration error. `--offline` skips network checks.

[1.0.0]: https://github.com/yefan9527/yefan/tree/main/linksentry
