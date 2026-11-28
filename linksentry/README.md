# LinkSentry

LinkSentry checks the links in your Markdown documentation: external URLs, relative
files and images, and `#heading` anchors. It is built for CI: findings carry a file
and line number, network flakiness is kept apart from real breakage, and exit codes
are predictable.

![LinkSentry checking the bundled examples/ folder](docs/screenshot.svg)

<sub>Real output of `linksentry` run inside [`examples/`](examples/). The plain-text
capture is in [`docs/sample-output.txt`](docs/sample-output.txt).</sub>

## Features

- **Every link syntax that matters**: inline links and images, nested badges
  (`[![ci](badge.svg)](url)`), reference-style links and definitions, `<autolinks>`,
  bare URLs, and `<a href>` / `<img src>` HTML inside Markdown. Anything in fenced or
  indented code blocks, inline code, HTML comments or YAML front matter is skipped.
- **External URLs**: `HEAD` first, with a streaming `GET` fallback when a server
  rejects `HEAD` (405, 403, 404, 501…). Redirects are followed. Retries use
  exponential back-off and honour `Retry-After`.
- **Two problem categories.** *Broken* means the link is wrong: 404, 410, other 4xx,
  a missing file or anchor, an undefined reference label. *Warning* means LinkSentry
  couldn't tell: DNS failure, timeout, refused or reset connection, TLS error, 429,
  401/403 (often bot protection) or 5xx. By default only broken links fail the run.
- **Local files and images**: relative paths, URL-encoded paths (`my%20notes.md`) and
  root-relative paths (`/docs/setup.md`, resolved against `--root`).
- **Anchors**: `#anchor` and `other.md#anchor` are checked against GitHub's slug
  rules, including duplicate headings (`#faq`, `#faq-1`, `#faq-2`), setext headings,
  Unicode headings and explicit `<a name>` / `id="…"` anchors.
- **Fast**: each URL is requested once, however many files link to it. Total and
  per-host concurrency are both capped, so one slow host can't stall the run and no
  single site gets hammered.
- **Reports for people and tools**: a colour terminal report grouped by file, a JSON
  report, and GitHub Actions annotations that appear inline on pull requests.
- **Config file** (`.linksentry.toml` or `[tool.linksentry]` in `pyproject.toml`),
  plus inline `<!-- linksentry-disable-next-line -->` comments.
- **`--offline`** mode checks files and anchors only. It needs no network and runs in
  milliseconds.

## Installation

Requires Python 3.11+.

```bash
# from the monorepo on GitHub
pip install "git+https://github.com/yefan9527/yefan.git#subdirectory=linksentry"

# from a local checkout of the monorepo
pip install ./linksentry
```

Both install a `linksentry` command. `python -m linksentry` works as well.

## Usage

```bash
linksentry                      # check every *.md / *.markdown under the current directory
linksentry docs/ README.md      # check specific directories and files
linksentry --offline            # files and anchors only, no network
linksentry -v                   # list every link, not only problems
linksentry --format json --output report.json
linksentry --github-annotations # inline annotations when running in GitHub Actions
```

### Walkthrough

The [`examples/`](examples/) folder is a small documentation tree with working links
and some deliberately broken ones. Its [`.linksentry.toml`](examples/.linksentry.toml)
ignores an internal host and excludes a `drafts/` folder. All output below was
captured from real runs, including the requests to `example.com`, `python.org` and
`httpbin.org`.

```console
$ cd examples && linksentry
README.md
    25:48  broken   docs/install.md  file not found: docs/install.md
    26:52  broken   #troubleshooting  no heading or anchor '#troubleshooting'
    27:61  broken   docs/api.md#authentication  no heading or anchor '#authentication' in docs/api.md
    28:41  broken   https://httpbin.org/status/404  HTTP 404 Not Found
    29:40  broken   [changes]  reference link label [changes] has no definition

docs/guide.md
     33:1  warning  https://linksentry-demo.invalid/page  DNS resolution failed

Checked 24 links in 3 files (6 unique URLs) in 0.59s: 16 ok, 5 broken, 1 warning, 2 ignored
$ echo $?
1
```

The `.invalid` host can't be resolved, so it is a **warning**: it is reported, but
on its own it would not fail the run. The exit code is 1 because of the five broken
links.

To see every link and why it passed, use `-v`:

```console
$ linksentry -v docs/guide.md
docs/guide.md
     3:32  ok       ../README.md#getting-started  file and anchor exist
     7:49  ok       #usage  anchor exists
    11:53  ok       api.md  file exists
    14:11  ok       img/logo.svg  file exists
    20:21  ok       https://example.com/  HTTP 200 OK
    21:10  ok       https://www.python.org/  HTTP 200 OK
    25:56  ok       #where-can-i-learn-more-1  anchor exists
    27:26  ignored  https://internal.example.com/dashboard  matched an ignore rule
    30:42  ignored  https://legacy-mirror.invalid/files  disabled by comment
     33:1  warning  https://linksentry-demo.invalid/page  DNS resolution failed

Checked 10 links in 1 file (3 unique URLs) in 0.59s: 7 ok, 0 broken, 1 warning, 2 ignored
$ echo $?
0
```

`--offline` skips the network and still catches every local problem:

```console
$ linksentry --offline
README.md
    25:48  broken   docs/install.md  file not found: docs/install.md
    26:52  broken   #troubleshooting  no heading or anchor '#troubleshooting'
    27:61  broken   docs/api.md#authentication  no heading or anchor '#authentication' in docs/api.md
    29:40  broken   [changes]  reference link label [changes] has no definition

Checked 24 links in 3 files (0 unique URLs, offline) in 0.01s: 12 ok, 4 broken, 0 warning, 2 ignored, 6 skipped
```

With `--github-annotations`, each problem is also printed as a workflow command.
GitHub shows these inline on the pull request diff:

```console
$ linksentry --github-annotations --offline README.md
::error file=README.md,line=25,col=48,title=LinkSentry%3A broken link::docs/install.md - file not found: docs/install.md
::error file=README.md,line=26,col=52,title=LinkSentry%3A broken link::#troubleshooting - no heading or anchor '#troubleshooting'
...
```

### JSON report

`--format json` prints to stdout; with `--output FILE` the report goes to the file and
a short text summary goes to stderr. Abridged example:

```json
{
  "schema_version": 1,
  "tool": "linksentry",
  "version": "1.0.0",
  "generated_at": "2026-11-28T08:56:54+00:00",
  "summary": {
    "files": 3, "links": 24, "unique_urls": 6,
    "ok": 16, "broken": 5, "warning": 1, "ignored": 2, "skipped": 0,
    "offline": false, "duration_seconds": 0.588
  },
  "files": ["README.md", "docs/api.md", "docs/guide.md"],
  "results": [
    {
      "file": "README.md", "line": 28, "column": 41,
      "target": "https://httpbin.org/status/404",
      "kind": "external", "source": "inline",
      "status": "broken", "reason": "http_404", "message": "HTTP 404 Not Found",
      "http_status": 404, "final_url": null
    }
  ]
}
```

| Field | Values |
| --- | --- |
| `status` | `ok`, `broken`, `warning`, `ignored`, `skipped` |
| `kind` | `external`, `local`, `anchor`, `reference`, `other` |
| `source` | `inline`, `image`, `reference-definition`, `reference-undefined`, `autolink`, `bare`, `html-a`, `html-img`, … |
| `reason` | `http_<code>`, `file_found`, `file_not_found`, `anchor_found`, `anchor_not_found`, `undefined_reference`, `dns_error`, `timeout`, `connection_refused`, `connection_reset`, `ssl_error`, `proxy_error`, `network_error`, `rate_limited`, `access_denied`, `server_error`, `unexpected_status`, `too_many_redirects`, `invalid_url`, `ignore_rule`, `inline_disable`, `offline`, `unsupported_scheme`, `anchors_disabled` |

`line` and `column` are 1-based. `final_url` is set when a redirect led to a
different URL.

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | No broken links (warnings are allowed unless `--fail-on warning`) |
| `1` | Broken links found, or warnings found with `--fail-on warning` / `--strict` |
| `2` | Usage or configuration error: bad flag, invalid config, missing path |

`--fail-on never` always exits 0 when the run itself succeeds. Use it for
report-only jobs.

### Command-line reference

```text
linksentry [PATHS ...] [options]

File selection
  --include GLOB            files to check; replaces the default **/*.md, **/*.markdown (repeatable)
  --exclude GLOB            files or directories to skip (repeatable)
  --no-default-excludes     also scan .git, node_modules, .venv, ...
  --root DIR                project root for /absolute links and config lookup (default: cwd)

Checking
  --offline                 skip external http(s) checks
  --no-anchors              do not check #anchors
  --ignore-url REGEX        ignore links whose target matches (repeatable)
  --timeout SECONDS         per-request timeout
  --retries N               retries for transient failures
  --concurrency N           max parallel requests
  --max-per-host N          max parallel requests per host
  --accept-status CODES     extra status codes treated as OK, e.g. 403,999

Output
  -f, --format {text,json}  report format (default: text)
  -o, --output FILE         write the report to FILE
  -v, --verbose             list every link, not only problems
  --color / --no-color      force colours on or off (default: auto, honours NO_COLOR)
  --github-annotations      emit ::error / ::warning workflow commands

Policy & config
  --fail-on {broken,warning,never}
  --strict                  same as --fail-on warning
  -c, --config FILE         use this .linksentry.toml or pyproject.toml
  --no-config               ignore config files
  -V, --version
```

### Silencing a single link

```markdown
<!-- linksentry-disable-next-line -->
[mirror that blocks bots](https://example.org/download)

Some text [flaky](https://example.net) <!-- linksentry-disable-line -->

<!-- linksentry-disable -->
Everything here is ignored.
<!-- linksentry-enable -->
```

## Configuration

LinkSentry looks for configuration in the project root (`--root`, the current
directory by default) and uses the first one it finds:

1. `.linksentry.toml`
2. the `[tool.linksentry]` table in `pyproject.toml`

`--config FILE` selects a file explicitly and `--no-config` disables lookup. Unknown
keys and wrong types are errors (exit code 2), so a typo can't silently switch off
a check.

```toml
# .linksentry.toml
include = ["**/*.md", "**/*.markdown"]
exclude = ["CHANGELOG.md", "vendor", "docs/legacy/**"]
ignore_urls = [
  "^https?://localhost",
  "^https://github\\.com/.+/(issues|pull)/new",
]
timeout = 10
retries = 2
concurrency = 16
max_per_host = 4
accepted_status = [999]   # e.g. LinkedIn answers 999 to bots
```

The same keys go in `pyproject.toml` under `[tool.linksentry]`.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `include` | list of globs | `["**/*.md", "**/*.markdown"]` | Files to check when scanning directories. |
| `exclude` | list of globs | `[]` | Files or directories to skip. A pattern without `/` matches a name at any depth (`vendor`, `CHANGELOG.md`). `**` crosses directories. |
| `use_default_excludes` | bool | `true` | Skip `.git`, `node_modules`, `.venv`, `venv`, `__pycache__`, `.tox`, `.nox`, tool caches and `site-packages`. |
| `ignore_urls` | list of regex | `[]` | Links whose target matches (Python `re.search`) are reported as `ignored`. Applies to URLs and to local paths. Alias: `ignore`. |
| `timeout` | number | `10.0` | Per-request timeout in seconds. |
| `retries` | int | `2` | Extra attempts for transient failures (timeouts, connection errors, 429, 5xx). |
| `backoff` | number | `0.5` | Base back-off in seconds; doubles on every retry. |
| `max_retry_wait` | number | `10.0` | Upper bound for any single wait, including `Retry-After`. |
| `concurrency` | int | `16` | Maximum parallel requests. |
| `max_per_host` | int | `4` | Maximum parallel requests to one host. |
| `accepted_status` | list of int | `[]` | Extra HTTP status codes treated as OK. 2xx (after redirects) is always OK. |
| `check_external` | bool | `true` | Set to `false` (or `offline = true`) to skip network checks. |
| `check_anchors` | bool | `true` | Validate `#anchor` fragments in Markdown targets. |
| `user_agent` | string | `LinkSentry/1.0.0 (+https://github.com/yefan9527/yefan)` | User-Agent header for requests. |
| `trust_env` | bool | `true` | Honour `HTTP(S)_PROXY`, `NO_PROXY` and `SSL_CERT_FILE` from the environment. |
| `fail_on` | string | `"broken"` | `broken`, `warning` or `never`. |

On the command line, `--exclude`, `--ignore-url` and `--accept-status` add to the
configured lists. `--include` replaces the list. Scalar flags override config values.

### How anchors are resolved

- Headings are slugified the way GitHub does it: lowercase, punctuation and symbols
  dropped, spaces turned into `-`, Unicode letters kept (`## Héllo, Wörld!` →
  `#héllo-wörld`, `## 中文 标题` → `#中文-标题`).
- Repeated headings get `-1`, `-2`, … suffixes, in document order.
- `<a name="x">` and any `id="x"` attribute also define anchors.
- Fragments are URL-decoded and matched case-insensitively. `#user-content-…` and
  the empty fragment `#` are accepted.
- Anchors into non-Markdown files (for example GitHub's `file.py#L10`) are not
  validated; only the file's existence is.
- Fragments on external URLs are not checked; the URL without its fragment is.

## GitHub Actions

A ready-to-use workflow is in
[`docs/github-action-example.yml`](docs/github-action-example.yml). Copy it to
`.github/workflows/links.yml` in your repository. The essential steps are:

```yaml
- uses: actions/setup-python@v5
  with:
    python-version: "3.12"
- run: pip install "git+https://github.com/yefan9527/yefan.git#subdirectory=linksentry"
- run: linksentry . --github-annotations --format json --output linksentry-report.json
```

Broken links fail the job and appear as annotations on the pull request.
Unreachable hosts show up as warning annotations without failing the build. The
example also includes a weekly scheduled job that runs with `--fail-on warning`, so
link rot in external sites is caught without blocking pull requests.

## Tech stack

- Python 3.11+ (standard library `tomllib`, `asyncio`, `argparse`)
- [httpx](https://www.python-httpx.org/) (BSD-3-Clause): async HTTP client
- [rich](https://github.com/Textualize/rich) (MIT): terminal rendering
- [pytest](https://pytest.org/) and [ruff](https://docs.astral.sh/ruff/) for
  development; [hatchling](https://hatch.pypa.io/) as the build backend

The Markdown scanner is a small purpose-built parser, not a full renderer. It keeps
exact line and column positions, and LinkSentry has only two runtime dependencies.

## Directory structure

```text
linksentry/
├── pyproject.toml              packaging metadata, `linksentry` console script
├── src/linksentry/
│   ├── cli.py                  argument parsing, exit codes
│   ├── config.py               .linksentry.toml / pyproject loading and validation
│   ├── discovery.py            recursive file discovery, include/exclude globs
│   ├── markdown.py             link + anchor extraction, GitHub slugs
│   ├── checker.py              orchestration, local file and anchor checks
│   ├── http.py                 async URL checks: retries, back-off, limits, cache
│   ├── report.py               terminal, JSON and GitHub annotation output
│   └── models.py               shared data classes
├── tests/                      pytest suite with a local HTTP server fixture
├── examples/                   sample docs with good and deliberately broken links
└── docs/
    ├── github-action-example.yml
    ├── sample-output.txt       captured terminal output
    └── screenshot.svg          the same output rendered by rich
```

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the
development setup. In short:

```bash
pip install -e ".[dev]"
ruff check src tests && ruff format --check src tests
pytest
```

## License

[MIT](LICENSE) © 2026 yefan9527

---

## 中文说明

LinkSentry 是一个面向开源项目的 Markdown 文档链接检查工具，适合在本地和 CI 中使用。

**主要功能**

- 检查外部 http(s) 链接：行内链接、引用式链接、自动链接、裸 URL，以及 Markdown 中的
  `<a href>` / `<img src>`。代码块、行内代码、HTML 注释和 YAML front matter 中的内容会被跳过。
- 检查本地相对路径的文件和图片是否存在。
- 按 GitHub 的规则检查标题锚点（`#anchor`、`other.md#anchor`），支持重复标题的
  `-1`/`-2` 后缀，以及 `<a name>` / `id` 显式锚点。
- 区分两类问题：**broken**（404/410、文件或锚点不存在等，确定失效）和 **warning**
  （DNS 失败、超时、连接重置、429、5xx 等暂时无法确认）。默认只有 broken 会让命令失败，
  使用 `--fail-on warning` 或 `--strict` 时 warning 也会导致失败。
- 支持并发、超时、带退避的重试、按主机限流，以及 URL 去重和缓存；`--offline` 模式下只检查本地文件和锚点。
- 支持终端彩色报告（按文件分组，带行号）、JSON 报告（`--format json --output report.json`）
  和 GitHub Actions 注解（`--github-annotations`）。
- 可通过 `.linksentry.toml` 或 `pyproject.toml` 的 `[tool.linksentry]` 配置忽略规则、超时、重试、并发数和可接受的状态码。

**安装与使用**

```bash
pip install "git+https://github.com/yefan9527/yefan.git#subdirectory=linksentry"
linksentry docs/ README.md
```

**退出码**：`0` 没有失效链接；`1` 发现失效链接；`2` 参数或配置错误。

GitHub Actions 示例见 [`docs/github-action-example.yml`](docs/github-action-example.yml)。
