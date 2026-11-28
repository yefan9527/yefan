"""External link checks against a real local HTTP server (no internet needed)."""

import asyncio
import time

import httpx
import pytest

from linksentry.config import Config
from linksentry.http import HttpChecker, classify_exception, classify_status, normalize_url
from linksentry.models import Status


def make_checker(**overrides) -> HttpChecker:
    params = {"timeout": 5.0, "retries": 0, "backoff": 0.0}
    params.update(overrides)
    cfg = Config(**params)
    cfg.validate()
    return HttpChecker(cfg)


def check_one(checker: HttpChecker, url: str):
    return checker.check([url])[normalize_url(url)]


def test_ok_and_definitely_broken_statuses(server):
    checker = make_checker()
    out = checker.check([server.url("/ok"), server.url("/notfound"), server.url("/gone")])
    assert out[server.url("/ok")].status is Status.OK
    assert out[server.url("/ok")].http_status == 200
    assert (out[server.url("/notfound")].status, out[server.url("/notfound")].reason) == (
        Status.BROKEN,
        "http_404",
    )
    assert out[server.url("/gone")].reason == "http_410"


def test_head_not_allowed_falls_back_to_get(server):
    checker = make_checker()
    assert check_one(checker, server.url("/no-head")).status is Status.OK
    assert check_one(checker, server.url("/head-404")).status is Status.OK
    assert ("HEAD", "/no-head") in server.state.methods
    assert ("GET", "/no-head") in server.state.methods
    # a healthy URL needs only the HEAD request
    check_one(checker, server.url("/ok"))
    assert ("GET", "/ok") not in server.state.methods


def test_redirects_are_followed(server):
    checker = make_checker()
    ok = check_one(checker, server.url("/redirect"))
    assert ok.status is Status.OK
    assert ok.final_url == server.url("/ok")
    broken = check_one(checker, server.url("/redirect-broken"))
    assert (broken.status, broken.http_status) == (Status.BROKEN, 404)


def test_rate_limit_is_warning_and_retried_with_retry_after(server):
    delays: list[float] = []

    async def fake_sleep(seconds: float) -> None:
        delays.append(seconds)

    cfg = Config(retries=2, backoff=0.5, max_retry_wait=30.0, timeout=5.0)
    checker = HttpChecker(cfg, sleep=fake_sleep)
    out = check_one(checker, server.url("/ratelimit"))
    assert (out.status, out.reason, out.http_status) == (Status.WARNING, "rate_limited", 429)
    assert out.attempts == 3
    assert server.hits["/ratelimit"] == 3
    assert delays == [7.0, 7.0]  # Retry-After (7s) wins over 0.5s/1.0s back-off


def test_backoff_is_exponential_and_capped(server):
    delays: list[float] = []

    async def fake_sleep(seconds: float) -> None:
        delays.append(seconds)

    cfg = Config(retries=3, backoff=1.0, max_retry_wait=3.0, timeout=5.0)
    out = check_one(HttpChecker(cfg, sleep=fake_sleep), server.url("/server-error"))
    assert (out.status, out.reason) == (Status.WARNING, "server_error")
    assert delays == [1.0, 2.0, 3.0]


def test_transient_failures_recover_with_retries(server):
    # /flaky answers 503 to its first two requests. Attempt 1 = HEAD 503 + GET 503
    # (the GET fallback also runs for 5xx), attempt 2 = HEAD 200.
    out = check_one(make_checker(retries=2), server.url("/flaky"))
    assert out.status is Status.OK
    assert out.attempts == 2
    assert server.hits["/flaky"] == 3


def test_retries_zero_reports_transient_failure_as_warning(server):
    out = check_one(make_checker(retries=0), server.url("/flaky"))
    assert (out.status, out.reason, out.attempts) == (Status.WARNING, "server_error", 1)


def test_timeout_is_warning_not_broken(server):
    out = check_one(make_checker(timeout=0.3), server.url("/slow"))
    assert (out.status, out.reason) == (Status.WARNING, "timeout")


def test_connection_refused_is_warning(closed_port):
    out = check_one(make_checker(), f"http://127.0.0.1:{closed_port}/x")
    assert (out.status, out.reason) == (Status.WARNING, "connection_refused")


def test_connection_reset_is_warning(server):
    out = check_one(make_checker(), server.url("/reset"))
    assert out.status is Status.WARNING
    assert out.reason in ("connection_reset", "network_error")


def test_dns_failure_is_warning_via_transport():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("[Errno -2] Name or service not known", request=request)

    cfg = Config(retries=1, backoff=0.0)
    checker = HttpChecker(cfg, transport=httpx.MockTransport(handler))
    out = checker.check(["https://no-such-host.invalid/"])["https://no-such-host.invalid/"]
    assert (out.status, out.reason, out.attempts) == (Status.WARNING, "dns_error", 2)


@pytest.mark.parametrize(
    ("exc", "reason", "status"),
    [
        (httpx.ConnectError("[Errno 8] nodename nor servname provided"), "dns_error", "warning"),
        (httpx.ConnectError("[Errno 111] Connection refused"), "connection_refused", "warning"),
        (httpx.ReadError("[Errno 104] Connection reset by peer"), "connection_reset", "warning"),
        (httpx.ReadTimeout("timed out"), "timeout", "warning"),
        (
            httpx.ConnectError("[SSL: CERTIFICATE_VERIFY_FAILED] certificate"),
            "ssl_error",
            "warning",
        ),
        (httpx.TooManyRedirects("loop"), "too_many_redirects", "broken"),
        (httpx.UnsupportedProtocol("bad scheme"), "invalid_url", "broken"),
    ],
)
def test_exception_classification(exc, reason, status):
    got_status, got_reason, _, _ = classify_exception(exc)
    assert (got_status.value, got_reason) == (status, reason)


@pytest.mark.parametrize(
    ("code", "status", "reason"),
    [
        (200, "ok", "http_200"),
        (404, "broken", "http_404"),
        (410, "broken", "http_410"),
        (401, "warning", "access_denied"),
        (403, "warning", "access_denied"),
        (400, "broken", "http_400"),
        (429, "warning", "rate_limited"),
        (503, "warning", "server_error"),
        (999, "warning", "unexpected_status"),
    ],
)
def test_status_classification(code, status, reason):
    got_status, got_reason, _, _ = classify_status(code, "", [])
    assert (got_status.value, got_reason) == (status, reason)


def test_accepted_status_codes(server):
    out = check_one(make_checker(accepted_status=[410]), server.url("/gone"))
    assert out.status is Status.OK


def test_urls_are_deduplicated_and_cached(server):
    checker = make_checker()
    urls = [server.url("/count"), server.url("/count#a"), server.url("/count#b")]
    out = checker.check(urls)
    assert len(out) == 1
    assert server.hits["/count"] == 1
    checker.check([server.url("/count")])  # served from cache
    assert server.hits["/count"] == 1


def test_per_host_concurrency_limit(server):
    checker = make_checker(concurrency=10, max_per_host=2)
    urls = [server.url(f"/slowish?i={i}") for i in range(6)]
    started = time.perf_counter()
    out = checker.check(urls)
    elapsed = time.perf_counter() - started
    assert all(o.status is Status.OK for o in out.values())
    assert server.state.max_in_flight <= 2
    assert elapsed >= 0.55  # 6 requests x 0.2s with at most 2 in parallel


def test_check_async_can_run_inside_running_loop(server):
    checker = make_checker()

    async def main():
        return await checker.check_async([server.url("/ok")])

    assert asyncio.run(main())[server.url("/ok")].status is Status.OK
