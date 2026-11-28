# Contributing to LinkSentry

Thanks for taking the time to improve LinkSentry. Bug reports, false-positive /
false-negative reports and pull requests are all welcome.

LinkSentry lives in the `linksentry/` directory of the
[yefan monorepo](https://github.com/yefan9527/yefan). All commands below are run from
that directory.

## Development setup

```bash
cd linksentry
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
```

Python 3.11 or newer is required.

## Running the checks

```bash
ruff check src tests               # lint
ruff format --check src tests      # formatting
pytest                             # test suite (no internet access needed)
linksentry examples --offline      # smoke test against the sample docs
```

The tests start a throw-away HTTP server on `127.0.0.1`, so they are deterministic and
work offline. Proxy environment variables are cleared for the duration of each test.

## Reporting a false positive or false negative

Please include:

1. the smallest Markdown snippet that reproduces the problem,
2. the command you ran and the LinkSentry version (`linksentry --version`),
3. what you expected and what you got (the `--format json` output is ideal).

For anchor problems, a link to the file rendered on GitHub helps a lot: GitHub's
rendering is the reference behaviour.

## Pull requests

- Keep changes focused; one logical change per pull request.
- Add or update tests for every behaviour change. Parser changes need a test in
  `tests/test_markdown.py`; HTTP behaviour belongs in `tests/test_http.py` and should
  use the local server fixture, never a real website.
- Run `ruff format` and make sure `ruff check` and `pytest` pass.
- Update `CHANGELOG.md` under an `Unreleased` heading.
- Runtime dependencies are deliberately few (`httpx`, `rich`). Please discuss new ones in
  an issue first.

## Project layout

See the "Directory structure" section of the [README](README.md#directory-structure).

## License

By contributing you agree that your contributions are licensed under the
[MIT License](LICENSE).
