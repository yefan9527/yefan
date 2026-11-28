# Example Project

This folder is a small documentation tree used to demonstrate LinkSentry. It contains
working links and a handful of **deliberately broken** ones.

## Getting Started

- Read the [user guide](docs/guide.md) and the [API reference](docs/api.md#endpoints).
- Jump to [configuration](#configuration) or the [FAQ](docs/guide.md#faq).
- The project logo: ![logo](docs/img/logo.svg)
- Official site: <https://example.com>

## Configuration

Settings live in [`.linksentry.toml`](.linksentry.toml). Code is never checked:

```toml
url = "https://this-is-inside-a-code-block.invalid"
```

and neither is inline code such as `https://inline-code.invalid`.

## Broken on purpose

- A page that was deleted: [old install guide](docs/install.md)
- A heading that does not exist: [troubleshooting](#troubleshooting)
- An anchor that does not exist in another file: [API auth](docs/api.md#authentication)
- A URL that returns 404: [httpbin 404](https://httpbin.org/status/404)
- A reference link with no definition: [changelog][changes]
