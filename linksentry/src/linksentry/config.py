"""Configuration loading from ``.linksentry.toml`` or ``[tool.linksentry]`` in pyproject."""

from __future__ import annotations

import re
import tomllib
from dataclasses import dataclass, field, fields
from pathlib import Path
from typing import Any

from linksentry import __version__

CONFIG_FILENAME = ".linksentry.toml"
DEFAULT_INCLUDE = ["**/*.md", "**/*.markdown"]
DEFAULT_EXCLUDED_DIRS = frozenset(
    {
        ".git",
        ".hg",
        ".svn",
        "node_modules",
        ".venv",
        "venv",
        "__pycache__",
        ".tox",
        ".nox",
        ".mypy_cache",
        ".pytest_cache",
        ".ruff_cache",
        "site-packages",
    }
)
DEFAULT_USER_AGENT = f"LinkSentry/{__version__} (+https://github.com/yefan9527/yefan)"
FAIL_ON_CHOICES = ("broken", "warning", "never")


class ConfigError(Exception):
    """Invalid configuration or usage. The CLI maps this to exit code 2."""


@dataclass
class Config:
    include: list[str] = field(default_factory=lambda: list(DEFAULT_INCLUDE))
    exclude: list[str] = field(default_factory=list)
    use_default_excludes: bool = True
    ignore_urls: list[str] = field(default_factory=list)
    timeout: float = 10.0
    retries: int = 2
    backoff: float = 0.5
    max_retry_wait: float = 10.0
    concurrency: int = 16
    max_per_host: int = 4
    accepted_status: list[int] = field(default_factory=list)
    check_external: bool = True
    check_anchors: bool = True
    user_agent: str = DEFAULT_USER_AGENT
    trust_env: bool = True
    fail_on: str = "broken"
    source: Path | None = None  # where the config was loaded from (not a config key)

    _compiled: list[re.Pattern[str]] = field(default_factory=list, repr=False)

    def compile(self) -> None:
        compiled = []
        for pattern in self.ignore_urls:
            try:
                compiled.append(re.compile(pattern))
            except re.error as exc:
                raise ConfigError(f"invalid ignore_urls regex {pattern!r}: {exc}") from exc
        self._compiled = compiled

    def is_ignored(self, target: str) -> bool:
        if len(self._compiled) != len(self.ignore_urls):
            self.compile()
        return any(p.search(target) for p in self._compiled)

    def validate(self) -> None:
        if self.timeout <= 0:
            raise ConfigError("timeout must be > 0")
        if self.retries < 0:
            raise ConfigError("retries must be >= 0")
        if self.backoff < 0 or self.max_retry_wait < 0:
            raise ConfigError("backoff and max_retry_wait must be >= 0")
        if self.concurrency < 1 or self.max_per_host < 1:
            raise ConfigError("concurrency and max_per_host must be >= 1")
        for code in self.accepted_status:
            if not 100 <= code <= 999:
                raise ConfigError(f"accepted_status contains an invalid HTTP status: {code}")
        if self.fail_on not in FAIL_ON_CHOICES:
            raise ConfigError(f"fail_on must be one of {', '.join(FAIL_ON_CHOICES)}")
        if not self.include:
            raise ConfigError("include must contain at least one glob")
        self.compile()


# Expected types for each key that may appear in a config file.
_SCHEMA: dict[str, tuple[type, ...]] = {
    "include": (list,),
    "exclude": (list,),
    "use_default_excludes": (bool,),
    "ignore_urls": (list,),
    "timeout": (int, float),
    "retries": (int,),
    "backoff": (int, float),
    "max_retry_wait": (int, float),
    "concurrency": (int,),
    "max_per_host": (int,),
    "accepted_status": (list,),
    "check_external": (bool,),
    "check_anchors": (bool,),
    "user_agent": (str,),
    "trust_env": (bool,),
    "fail_on": (str,),
}
_LIST_ITEM_TYPE = {
    "include": str,
    "exclude": str,
    "ignore_urls": str,
    "accepted_status": int,
}
# Friendly aliases accepted in config files.
_ALIASES = {"ignore": "ignore_urls", "ignore_paths": "exclude", "offline": None}


def _apply(cfg: Config, data: dict[str, Any], origin: Path) -> None:
    known = {f.name for f in fields(Config)} - {"source", "_compiled"}
    unknown = []
    for raw_key, value in data.items():
        key = raw_key.replace("-", "_")
        if key == "offline":
            if not isinstance(value, bool):
                raise ConfigError(f"{origin}: 'offline' must be a boolean")
            cfg.check_external = not value
            continue
        key = _ALIASES.get(key) or key
        if key not in known:
            unknown.append(raw_key)
            continue
        expected = _SCHEMA[key]
        # bool is a subclass of int; reject it for numeric keys
        if not isinstance(value, expected) or (bool not in expected and isinstance(value, bool)):
            names = " or ".join(t.__name__ for t in expected)
            raise ConfigError(f"{origin}: '{raw_key}' must be of type {names}")
        if key in _LIST_ITEM_TYPE:
            item_type = _LIST_ITEM_TYPE[key]
            if not all(isinstance(v, item_type) and not isinstance(v, bool) for v in value):
                raise ConfigError(
                    f"{origin}: every item of '{raw_key}' must be {item_type.__name__}"
                )
            value = list(value)
        if key in ("timeout", "backoff", "max_retry_wait"):
            value = float(value)
        setattr(cfg, key, value)
    if unknown:
        raise ConfigError(f"{origin}: unknown configuration key(s): {', '.join(sorted(unknown))}")


def _read_toml(path: Path) -> dict[str, Any]:
    try:
        with path.open("rb") as fh:
            return tomllib.load(fh)
    except tomllib.TOMLDecodeError as exc:
        raise ConfigError(f"{path}: invalid TOML: {exc}") from exc
    except OSError as exc:
        raise ConfigError(f"cannot read config file {path}: {exc}") from exc


def _table_from(path: Path) -> dict[str, Any] | None:
    data = _read_toml(path)
    if path.name == "pyproject.toml":
        tool = data.get("tool", {})
        section = tool.get("linksentry") if isinstance(tool, dict) else None
        if section is None:
            return None
        if not isinstance(section, dict):
            raise ConfigError(f"{path}: [tool.linksentry] must be a table")
        return section
    # .linksentry.toml: keys at the top level, or under a [linksentry] table
    if "linksentry" in data and isinstance(data["linksentry"], dict) and len(data) == 1:
        return data["linksentry"]
    return data


def find_config(directory: Path) -> Path | None:
    """Return the config file to use for ``directory`` (``.linksentry.toml`` wins)."""
    candidate = directory / CONFIG_FILENAME
    if candidate.is_file():
        return candidate
    pyproject = directory / "pyproject.toml"
    if pyproject.is_file() and _table_from(pyproject) is not None:
        return pyproject
    return None


def load_config(explicit: Path | None = None, search_dir: Path | None = None) -> Config:
    """Load configuration from ``explicit`` or discover it in ``search_dir``."""
    cfg = Config()
    path: Path | None
    if explicit is not None:
        if not explicit.is_file():
            raise ConfigError(f"config file not found: {explicit}")
        path = explicit
    else:
        path = find_config(search_dir or Path.cwd())
    if path is not None:
        table = _table_from(path)
        if table is None:
            raise ConfigError(f"{path}: no [tool.linksentry] section found")
        _apply(cfg, table, path)
        cfg.source = path
    return cfg
