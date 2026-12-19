FROM python:3.12-slim-bookworm AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /srv
COPY backend/requirements-render.txt ./
RUN pip install --only-binary=:all: -r requirements-render.txt
RUN pip check && python -m compileall -q /usr/local/lib/python3.12

FROM node:22-bookworm-slim AS ui
WORKDIR /ui
ENV NEXT_TELEMETRY_DISABLED=1 CYCLONEX_EXPORT=1
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build && du -sh out && (cat /sys/fs/cgroup/memory.peak || true) && test -f out/index.html && test -f out/lab/index.html && test -f out/explore/index.html

FROM runtime
ENV CX_ONNX=1 MALLOC_ARENA_MAX=2 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 CYCLONEX_PUBLIC=1 CYCLONEX_WEB_ROOT=/srv/web
RUN mkdir -p data/cache && chown 10001:10001 data/cache
COPY backend/app ./app
COPY backend/data/models ./data/models
COPY deploy/start-render.sh ./
RUN sed -i 's/\r$//' start-render.sh && sh -c 'set -eu; test -x /bin/sh'
COPY --from=ui /ui/out ./web
USER 10001:10001
RUN python -c "from app.production import application; from app.providers.registry import registry_snapshot; assert registry_snapshot()['model_loaded']"
EXPOSE 10000
CMD ["sh","/srv/start-render.sh"]
