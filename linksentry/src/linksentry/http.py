"""Concurrent external URL checking with retries, back-off and per-host limits."""

from __future__ import annotations

import asyncio
import email.utils
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from urllib.parse import urlsplit, urlunsplit

import httpx

from linksentry.config import Config
from linksentry.models import Status, UrlOutcome

# Statuses that are retried (transient by nature).
_RETRYABLE_STATUS = {408, 425, 429, 500, 502, 503, 504}

_DNS_MARKERS = (
    "name or service not known",
    "nodename nor servname",
    "temporary failure in name resolution",
    "getaddrinfo failed",
    "no address associated",
    "name resolution",
    "could not resolve",
    "errno -2]",
    "errno -3]",
    "errno -5]",
    "errno 8]",
    "errno 11001]",
    "errno 11004]",
)
_REFUSED_MARKERS = ("connection refused", "errno 111]", "errno 61]", "errno 10061]")
_RESET_MARKERS = ("connection reset", "reset by peer", "broken pipe", "errno 104]", "errno 54]")
_SSL_MARKERS = ("certificate", "ssl", "tls")


def normalize_url(url: str) -> str:
    """Canonical form used for de-duplication: no fragment, protocol-relative -> https."""
    if url.startswith("//"):
        url = "https:" + url
    parts = urlsplit(url)
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), parts.path, parts.query, ""))


@dataclass(slots=True)
class _Attempt:
    outcome: UrlOutcome
    retryable: bool
    retry_after: float | None = None


def _exception_chain_text(exc: BaseException) -> str:
    parts = []
    seen: set[int] = set()
    current: BaseException | None = exc
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        parts.append(f"{type(current).__name__}: {current}")
        current = current.__cause__ or current.__context__
    return " | ".join(parts).lower()


def classify_exception(exc: BaseException) -> tuple[Status, str, str, bool]:
    """Map a transport exception to (status, reason, message, retryable).

    Network-level failures are *warnings* (the link may be fine; we could not tell),
    while malformed URLs and redirect loops are definite breakage.
    """
    text = _exception_chain_text(exc)
    if isinstance(exc, httpx.TimeoutException):
        kind = type(exc).__name__
        return Status.WARNING, "timeout", f"request timed out ({kind})", True
    if isinstance(exc, httpx.TooManyRedirects):
        return Status.BROKEN, "too_many_redirects", "too many redirects", False
    if isinstance(exc, (httpx.InvalidURL, httpx.UnsupportedProtocol)):
        return Status.BROKEN, "invalid_url", f"invalid URL: {exc}", False
    if isinstance(exc, httpx.ProxyError):
        return Status.WARNING, "proxy_error", f"proxy error: {exc}", True
    if any(m in text for m in _DNS_MARKERS):
        return Status.WARNING, "dns_error", "DNS resolution failed", True
    if any(m in text for m in _REFUSED_MARKERS):
        return Status.WARNING, "connection_refused", "connection refused", True
    if any(m in text for m in _RESET_MARKERS) or isinstance(exc, httpx.RemoteProtocolError):
        return Status.WARNING, "connection_reset", "connection reset or closed by server", True
    if isinstance(exc, httpx.ConnectError) and any(m in text for m in _SSL_MARKERS):
        return Status.WARNING, "ssl_error", f"TLS/SSL error: {exc}", False
    if isinstance(exc, httpx.TransportError):
        detail = str(exc) or type(exc).__name__
        return Status.WARNING, "network_error", f"network error: {detail}", True
    return Status.WARNING, "network_error", f"unexpected error: {type(exc).__name__}: {exc}", False


def classify_status(
    code: int, phrase: str, accepted: Iterable[int]
) -> tuple[Status, str, str, bool]:
    """Map an HTTP status code to (status, reason, message, retryable)."""
    message = f"HTTP {code} {phrase}".strip()
    if 200 <= code < 400 or code in set(accepted):
        return Status.OK, f"http_{code}", message, False
    if code == 429:
        return Status.WARNING, "rate_limited", message + " (rate limited)", True
    if code in (408, 425):
        return Status.WARNING, "timeout", message, True
    if code in (401, 403):
        # Often bot protection (Cloudflare & co.) or a login wall, not a dead page.
        return Status.WARNING, "access_denied", message + " (access denied)", False
    if 500 <= code < 600:
        return Status.WARNING, "server_error", message, code in _RETRYABLE_STATUS
    if 400 <= code < 500:
        return Status.BROKEN, f"http_{code}", message, False
    return Status.WARNING, "unexpected_status", message, False


def _parse_retry_after(value: str | None) -> float | None:
    if not value:
        return None
    value = value.strip()
    if value.isdigit():
        return float(value)
    try:
        when = email.utils.parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return None
    if when is None:
        return None
    return max(0.0, when.timestamp() - time.time())


class HttpChecker:
    """Checks unique URLs once each, concurrently, and caches the outcome."""

    def __init__(
        self,
        config: Config,
        transport: httpx.AsyncBaseTransport | None = None,
        sleep: Callable[[float], object] | None = None,
    ) -> None:
        self.config = config
        self._transport = transport
        self._sleep = sleep or asyncio.sleep
        self.cache: dict[str, UrlOutcome] = {}
        self.requests_made = 0

    # -- public API -----------------------------------------------------------------

    def check(self, urls: Iterable[str]) -> dict[str, UrlOutcome]:
        """Synchronously check ``urls``; returns a mapping keyed by normalized URL."""
        return asyncio.run(self.check_async(urls))

    async def check_async(self, urls: Iterable[str]) -> dict[str, UrlOutcome]:
        urls = list(urls)
        pending = sorted({normalize_url(u) for u in urls} - set(self.cache))
        if pending:
            cfg = self.config
            limits = httpx.Limits(
                max_connections=cfg.concurrency, max_keepalive_connections=cfg.concurrency
            )
            kwargs: dict[str, object] = {
                "follow_redirects": True,
                "max_redirects": 10,
                "timeout": httpx.Timeout(cfg.timeout),
                "headers": {
                    "User-Agent": cfg.user_agent,
                    "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
                },
                "limits": limits,
                "trust_env": cfg.trust_env,
            }
            if self._transport is not None:
                kwargs["transport"] = self._transport
            global_sem = asyncio.Semaphore(cfg.concurrency)
            host_sems: dict[str, asyncio.Semaphore] = {}
            async with httpx.AsyncClient(**kwargs) as client:  # type: ignore[arg-type]
                outcomes = await asyncio.gather(
                    *(self._check_one(client, u, global_sem, host_sems) for u in pending)
                )
            for url, outcome in zip(pending, outcomes, strict=True):
                self.cache[url] = outcome
        return {normalize_url(u): self.cache[normalize_url(u)] for u in urls}

    # -- internals ------------------------------------------------------------------

    async def _check_one(
        self,
        client: httpx.AsyncClient,
        url: str,
        global_sem: asyncio.Semaphore,
        host_sems: dict[str, asyncio.Semaphore],
    ) -> UrlOutcome:
        cfg = self.config
        host = urlsplit(url).hostname or ""
        host_sem = host_sems.setdefault(host, asyncio.Semaphore(cfg.max_per_host))
        attempt_no = 0
        while True:
            attempt_no += 1
            async with host_sem, global_sem:
                attempt = await self._attempt(client, url)
            attempt.outcome.attempts = attempt_no
            if not attempt.retryable or attempt_no > cfg.retries:
                return attempt.outcome
            delay = cfg.backoff * (2 ** (attempt_no - 1))
            if attempt.retry_after is not None:
                delay = max(delay, attempt.retry_after)
            delay = min(delay, cfg.max_retry_wait)
            if delay > 0:
                await self._sleep(delay)

    async def _attempt(self, client: httpx.AsyncClient, url: str) -> _Attempt:
        accepted = self.config.accepted_status
        try:
            self.requests_made += 1
            response = await client.head(url)
            code, phrase = response.status_code, response.reason_phrase
            final_url, headers = str(response.url), response.headers
            if code >= 400 and code not in accepted and code != 429:
                # Many servers mishandle HEAD (405, 403, 404, 501...). Confirm with GET,
                # streaming so that the body is never downloaded.
                self.requests_made += 1
                async with client.stream("GET", url) as get_response:
                    code, phrase = get_response.status_code, get_response.reason_phrase
                    final_url, headers = str(get_response.url), get_response.headers
        except Exception as exc:  # noqa: BLE001 - every failure must become a verdict
            status, reason, message, retryable = classify_exception(exc)
            return _Attempt(UrlOutcome(status, reason, message), retryable)
        status, reason, message, retryable = classify_status(code, phrase, accepted)
        outcome = UrlOutcome(
            status,
            reason,
            message,
            http_status=code,
            final_url=final_url if final_url.rstrip("/") != url.rstrip("/") else None,
        )
        retry_after = _parse_retry_after(headers.get("Retry-After")) if retryable else None
        return _Attempt(outcome, retryable, retry_after)
