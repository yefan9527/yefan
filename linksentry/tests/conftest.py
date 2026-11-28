"""Shared fixtures: a deterministic local HTTP server and helpers to build doc trees."""

from __future__ import annotations

import socket
import textwrap
import threading
import time
from collections import Counter
from collections.abc import Callable, Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

_PROXY_VARS = [
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
]


@pytest.fixture(autouse=True)
def _no_proxies(monkeypatch: pytest.MonkeyPatch) -> None:
    """Make every test talk to 127.0.0.1 directly, whatever the host environment."""
    for var in _PROXY_VARS:
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("NO_PROXY", "*")
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)


class _State:
    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.hits: Counter[str] = Counter()
        self.methods: list[tuple[str, str]] = []
        self.in_flight = 0
        self.max_in_flight = 0

    def reset(self) -> None:
        with self.lock:
            self.hits.clear()
            self.methods.clear()
            self.in_flight = 0
            self.max_in_flight = 0


class _Handler(BaseHTTPRequestHandler):
    server_version = "LinkSentryTest/1.0"
    protocol_version = "HTTP/1.1"
    state: _State  # set on the class by the fixture

    def log_message(self, format: str, *args: object) -> None:  # silence stderr
        pass

    def _send(self, code: int, headers: dict[str, str] | None = None, body: bytes = b"") -> None:
        self.send_response(code)
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD" and body:
            self.wfile.write(body)

    def _handle(self) -> None:
        path = self.path.split("?", 1)[0]
        st = self.state
        with st.lock:
            st.hits[path] += 1
            st.methods.append((self.command, path))
            hit = st.hits[path]
            st.in_flight += 1
            st.max_in_flight = max(st.max_in_flight, st.in_flight)
        try:
            self._route(path, hit)
        finally:
            with st.lock:
                st.in_flight -= 1

    def _route(self, path: str, hit: int) -> None:
        if path in ("/ok", "/ok2", "/count"):
            self._send(200, body=b"hello")
        elif path == "/notfound":
            self._send(404, body=b"nope")
        elif path == "/gone":
            self._send(410)
        elif path == "/no-head":
            self._send(405 if self.command == "HEAD" else 200)
        elif path == "/head-404":
            self._send(404 if self.command == "HEAD" else 200)
        elif path == "/redirect":
            self._send(301, {"Location": "/ok"})
        elif path == "/redirect-broken":
            self._send(302, {"Location": "/notfound"})
        elif path == "/ratelimit":
            self._send(429, {"Retry-After": "7"})
        elif path == "/server-error":
            self._send(503)
        elif path == "/flaky":
            self._send(503 if hit <= 2 else 200)
        elif path == "/slow":
            time.sleep(1.5)
            self._send(200)
        elif path == "/slowish":
            time.sleep(0.2)
            self._send(200)
        elif path == "/reset":
            # Close the socket without sending any response.
            self.close_connection = True
            self.connection.shutdown(socket.SHUT_RDWR)
        else:
            self._send(404)

    do_GET = _handle
    do_HEAD = _handle


class _QuietServer(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request: object, client_address: object) -> None:
        pass  # the /reset route aborts connections on purpose


class LocalServer:
    def __init__(self) -> None:
        self.state = _State()
        handler = type("Handler", (_Handler,), {"state": self.state})
        self.httpd = _QuietServer(("127.0.0.1", 0), handler)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    def url(self, path: str) -> str:
        return f"http://127.0.0.1:{self.port}{path}"

    @property
    def hits(self) -> Counter[str]:
        return self.state.hits


@pytest.fixture(scope="session")
def _server_session() -> Iterator[LocalServer]:
    server = LocalServer()
    server.thread.start()
    yield server
    server.httpd.shutdown()
    server.httpd.server_close()


@pytest.fixture
def server(_server_session: LocalServer) -> LocalServer:
    _server_session.state.reset()
    return _server_session


@pytest.fixture
def closed_port() -> int:
    """A localhost port with nothing listening on it."""
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


@pytest.fixture
def make_docs(tmp_path: Path) -> Callable[..., Path]:
    """Write ``{relative_path: content}`` into tmp_path and return tmp_path."""

    def _make(files: dict[str, str]) -> Path:
        for rel, content in files.items():
            p = tmp_path / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(textwrap.dedent(content), encoding="utf-8")
        return tmp_path

    return _make
