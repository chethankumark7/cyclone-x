"""Single-worker, same-origin Render entry point."""
import asyncio
import os
import time
from collections import deque
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse
from starlette.staticfiles import StaticFiles

from .main import app as api, lifespan, health, MAX_UPLOAD_BYTES

root = Path(os.environ["CYCLONEX_WEB_ROOT"])
for page in ("index.html", "explore/index.html", "lab/index.html"):
    if not (root / page).is_file():
        raise RuntimeError(f"Missing web export {page}")

site = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
site.get("/health")(health)
site.mount("/api/py", api)
site.mount("/", StaticFiles(directory=root, html=True))

# Bound total upstream work even behind a proxy with untrusted forwarded IPs.
requests, uploads = deque(), deque()
active = uploading = 0


async def application(scope, receive, send):
    global active, uploading
    if scope["type"] != "http":
        return await site(scope, receive, send)
    path = scope["path"]
    if path in ("/lab", "/explore"):
        scope = dict(scope, path=path + "/")
    if os.getenv("RENDER") == "true":
        scope = dict(scope, scheme="https")
    post = scope["method"] == "POST"
    limited = path.startswith("/api/py/") and path != "/api/py/health"
    started = False

    async def reply(status, message):
        headers = {"Retry-After": "60"} if status == 429 else {}
        await JSONResponse({"detail": message}, status, headers)(scope, receive, send)

    async def secure(event):
        nonlocal started
        if event["type"] == "http.response.start":
            started = True
            headers = MutableHeaders(scope=event)
            headers["X-Content-Type-Options"] = "nosniff"
            headers["X-Frame-Options"] = "DENY"
            headers["Referrer-Policy"] = "same-origin"
            if path.startswith("/_next/static/"):
                headers["Cache-Control"] = "public,max-age=31536000,immutable"
        await send(event)

    if post:
        if path != "/api/py/lab/analyze":
            return await reply(405, "Unsupported upload route")
        h = Headers(scope=scope)
        try:
            if h.get("origin") and urlsplit(h["origin"]).netloc != h.get("host"):
                return await reply(403, "Cross-origin upload denied")
            size = int(h.get("content-length", "-1"))
        except ValueError:
            return await reply(400, "Invalid headers")
        if size < 0 or "transfer-encoding" in h:
            return await reply(411, "Content-Length required")
        if size > MAX_UPLOAD_BYTES + 65536:
            return await reply(413, "Image exceeds 8 MiB")
    if limited:
        now = time.monotonic()
        for queue in (requests, uploads):
            while queue and queue[0] <= now - 60:
                queue.popleft()
        if active >= 12 or len(requests) >= 180 or (post and (uploading or len(uploads) >= 6)):
            return await reply(429, "Service busy. Retry in one minute.")
        active += 1
        requests.append(now)
        if post:
            uploading += 1
            uploads.append(now)
    async def timed_receive():
        return await asyncio.wait_for(receive(), 15)
    try:
        deadline = 180 if path.startswith('/api/py/cyclones/historical') else 85
        async with asyncio.timeout(deadline if limited and not post else None):
            await site(scope, timed_receive, secure)
    except TimeoutError:
        if started:
            raise
        await reply(504, "Request timed out")
    finally:
        if limited:
            active -= 1
            uploading -= int(post)

