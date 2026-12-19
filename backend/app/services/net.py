"""HTTP access with short-lived caching and stale-on-error fallback."""
from __future__ import annotations

import json
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import httpx

USER_AGENT = "CYCLONE-X/0.1 (research demo; https://github.com/cyclone-x)"


class UpstreamError(RuntimeError):
    def __init__(self, source: str, message: str):
        super().__init__(message)
        self.source = source
        self.message = message


@dataclass
class Fetched:
    data: Any
    stale: bool
    fetched_at: str
    from_cache: bool = False


_cooldown: dict[str,float] = {}
_client: httpx.AsyncClient | None = None
_cache: dict[str, dict[str, Any]] = {}


def _get_client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(
            timeout=httpx.Timeout(25.0, connect=10.0),
            follow_redirects=True,
            headers={"User-Agent": USER_AGENT},
        )
    return _client


async def close_client() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def clear_cache() -> None:
    _cache.clear()


async def fetch(
    url: str,
    *,
    ttl: float = 300.0,
    source: str = "upstream",
    attempts: int = 2,
    max_bytes: int = 8_000_000,
    accept: str | None = None,
) -> Fetched:
    """GET a URL. On failure, return stale cache when available."""
    now = time.time()
    entry = _cache.get(url)
    if entry is not None and entry["expires"] > now:
        return Fetched(entry["data"], False, entry["fetched_at"], True)

    last_error = "request failed"
    if _cooldown.get(source, 0) > now:
        attempts = 0
        last_error = "Rate limited. Retry after the provider cooldown."
    for attempt in range(attempts):
        try:
            headers = {"Accept": accept} if accept else None
            res = await _get_client().get(url, headers=headers)
            if res.status_code == 429:
                delay = res.headers.get("Retry-After", "")
                _cooldown[source] = now + (int(delay) if delay.isdigit() else 60)
                last_error = "Provider rate limit reached."
                break
            if res.status_code >= 400:
                raise UpstreamError(source, f"HTTP {res.status_code} from {source}")
            body = res.content
            if len(body) > max_bytes:
                raise UpstreamError(source, f"response from {source} is too large")
            fetched_at = _now()
            while _cache and (len(_cache) >= 64 or sum(len(e["data"]) for e in _cache.values()) + len(body) > 32*1024*1024):
                _cache.pop(next(iter(_cache)))
            _cache[url] = {
                "data": body, "expires": time.time() + ttl, "fetched_at": fetched_at,
                "stored": time.time(),
            }
            return Fetched(body, False, fetched_at, False)
        except Exception as exc:  # noqa: BLE001 - converted to a domain error below
            last_error = exc.message if isinstance(exc,UpstreamError) else type(exc).__name__
            if attempt + 1 < attempts:
                continue
    if entry is not None:
        return Fetched(entry["data"], True, entry["fetched_at"], True)
    raise UpstreamError(source, f"{source} is unavailable: {last_error}")


async def fetch_json(url: str, *, ttl: float = 300.0, source: str = "upstream", attempts: int = 2) -> Fetched:
    fetched = await fetch(url, ttl=ttl, source=source, attempts=attempts, accept="application/json")
    try:
        data = json.loads(fetched.data)
    except Exception as exc:  # noqa: BLE001
        raise UpstreamError(source, f"{source} returned invalid JSON") from exc
    return Fetched(data, fetched.stale, fetched.fetched_at, fetched.from_cache)


async def fetch_text(url: str, *, ttl: float = 300.0, source: str = "upstream", attempts: int = 2, max_bytes: int = 30_000_000) -> Fetched:
    fetched = await fetch(url, ttl=ttl, source=source, attempts=attempts, max_bytes=max_bytes)
    return Fetched(fetched.data.decode("utf-8", errors="replace"), fetched.stale, fetched.fetched_at, fetched.from_cache)
