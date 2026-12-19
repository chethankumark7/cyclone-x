#!/bin/sh
set -eu
exec python -m uvicorn app.production:application --host 0.0.0.0 --port "${PORT:-10000}" --workers 1 --no-proxy-headers --timeout-keep-alive 5 --timeout-graceful-shutdown 20 --log-level info
