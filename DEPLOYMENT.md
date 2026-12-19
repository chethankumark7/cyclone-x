**Public research deployment** — Follow the [Render guide](docs/RENDER_DEPLOYMENT.md). The single Docker service supersedes older hosting instructions below.

# CYCLONE-X — export, build and deployment guide

This guide covers the source export, local run, build settings, environment variables and hosting options. CYCLONE-X is a development demonstration, not a production release. No deployment to an external account was performed, and no credentials were used.

## 1. Architecture summary

| Part | Stack | Location | Default port |
| --- | --- | --- | --- |
| Frontend | Next.js 16.5.2 (App Router), React 19.3.1, TypeScript, Tailwind CSS 3.4.17, globe.gl + Three.js | `frontend/` | 3000 |
| Backend | Python 3.12, FastAPI 0.168.1, Uvicorn, httpx, NumPy, Pillow, PyYAML | `backend/app/` | 8000 |
| AI runtime | PyTorch 2.6.0 CPU, torchvision 0.21.0; Cloudie checkpoint (45 MB) + NumPy baselines | `backend/data/models/` | — |
| Data | Open-Meteo, GDACS, NOAA IBTrACS, NASA GIBS — all keyless public sources | `backend/app/services/` | — |
| Database | None. In-process caches plus files in `backend/data/cache/` | — | — |

Request flow:

1. The browser calls same-origin `/api/py/*` on the Next.js server.
2. `frontend/next.config.ts` rewrites `/api/py/:path*` to `${BACKEND_URL}/:path*` (default `http://127.0.0.1:8000`).
3. FastAPI serves weather, active cyclones, historical storms, satellite images and the Lab analysis endpoints. Models sit behind provider contracts selected in `backend/app/config.py`.
4. The frontend only consumes the task outputs. It never names a model.

Static assets needed at runtime are bundled in `frontend/public/` (globe textures, country polygons, sample IR images). Model weights and sample inputs for the backend are in `backend/data/`. The IBTrACS CSV is not bundled in the ZIP; the backend downloads it on first historical request (about 12 MB) into `backend/data/cache/`.

## 2. Local run (from the extracted ZIP)

### Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate             # Windows: .venv\Scripts\activate
pip install torch==2.6.0 torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Optional check: `curl http://127.0.0.1:8000/health`.

### Frontend

```bash
cd frontend
npm ci
npm run dev                           # http://localhost:3000
# production build:
npm run build
npm run start                         # http://localhost:3000
```

`BACKEND_URL` is optional locally. If the backend runs on another host or port, set `BACKEND_URL` when you build and start the frontend (for example `BACKEND_URL=http://127.0.0.1:8100 npm run build`). Next.js reads it in `next.config.ts` during the build and bakes the rewrite target into the build output.

## 3. Build settings

| Setting | Frontend | Backend |
| --- | --- | --- |
| Runtime | Node.js 20.9+ (Docker image uses Node 22; checks used Node 24) | Python 3.12 |
| Install | `npm ci` (or `npm install`) | `pip install torch==2.6.0 torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cpu` then `pip install -r requirements.txt` |
| Build | `npm run build` | None (interpreted Python; model artifacts are pre-trained) |
| Output | `.next/` (plus `public/` and runtime `node_modules`) | `app/` source + `data/` artifacts |
| Start | `npm run start` — listens on `0.0.0.0:3000` | `uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}` |
| Health check | `/` | `/health` |
| Persistent storage | None required | Optional volume for `/app/data/cache` (only avoids re-downloading the IBTrACS CSV) |
| Memory | Small (static assets + SSR shell) | CPU PyTorch loads the 45 MB checkpoint; plan for about 1 GB RAM |

## 4. Environment variables

None are required for a local default run. No API keys, passwords or tokens are used.

| Variable | Used by | Required | Default | Purpose |
| --- | --- | --- | --- | --- |
| `BACKEND_URL` | Next.js server (build time) | No | `http://127.0.0.1:8000` | Rewrite target for `/api/py/*`. Must be reachable from the Next.js server. |
| `CYCLONEX_CORS_ORIGINS` | FastAPI | No | `http://localhost:3000,http://127.0.0.1:3000` | Browser origins allowed to call FastAPI directly. Not needed when the browser uses the Next.js proxy. |
| `CYCLONEX_IBTRACS_URL` | FastAPI | No | NOAA NCEI last-3-years CSV URL | Override to use a mirrored IBTrACS CSV. |
| `CYCLONEX_IDENTIFICATION_PROVIDER` | FastAPI | No | `cloudie_gate_v1` | Provider registry override. |
| `CYCLONEX_CLASSIFICATION_PROVIDER` | FastAPI | No | `structure_cloudie_v1` | Provider registry override. |
| `CYCLONEX_GENESIS_PROVIDER` | FastAPI | No | `cyclonex_logistic_v0_1` | Provider registry override. |
| `CYCLONEX_TRACK_PROVIDER` | FastAPI | No | `cyclonex_ridge_track_v0_1` | Provider registry override. |
| `CYCLONEX_INTENSITY_PROVIDER` | FastAPI | No | `cloudie_resnet18_nasa_v1` | Provider registry override. |
| `PORT` | Container command | No | `8000` | Backend listen port in the Docker image. |

Frontend env files (`.env.local`) and real `.env` files are excluded from the export. `.env.example` at the repository root and `backend/.env.example` list the same names without secrets.

## 5. Deployment-ready package (Docker)

The repository includes a two-service Docker setup that preserves the existing same-origin proxy:

- `docker-compose.yml` — runs `backend` (internal port 8000) and `frontend` (published port 3000).
- `deploy/backend.Dockerfile` — Python 3.12 slim, CPU PyTorch, app, model data and scripts.
- `deploy/frontend.Dockerfile` — Node 22 slim, `npm ci`, `npm run build`, then `npm run start`.
- `.dockerignore` — excludes `node_modules`, `.next`, `.venv`, caches, `.env` files, QA screenshots and `.git`.

```bash
docker compose up --build
# open http://localhost:3000
```

Notes:

- The frontend image receives `BACKEND_URL=http://backend:8000` as a build argument. If the backend service name, port or public URL changes, rebuild the frontend image.
- Docker was not available in the export environment, so the image build itself was not run there. The equivalent install, production build, start and route checks were run outside Docker on the extracted ZIP.
- The image contains no database and no secrets. Model training scripts are included for reproducibility but are not run at container start.

## 6. Hosting platform recommendation

Netlify and Cloudflare Pages are not suitable for this application as a whole: the backend is a persistent FastAPI/PyTorch service with a 45 MB checkpoint and file cache, not a static site or edge function. Freebuff Sites (Cloudflare Workers) is also not suitable for the same reason.

**Recommended split:**

1. **Backend** — deploy the backend container to a host that runs Docker: Render (Web Service with Dockerfile), Railway, Fly.io, Koyeb or a small VM. Use `deploy/backend.Dockerfile`, repository root as build context, health check `/health`, and let the host set `PORT`. CPU-only is sufficient. After deploy, note the public HTTPS backend URL.
2. **Frontend** — deploy to **Vercel** from the `frontend` directory:
   - Framework preset: Next.js.
   - Root directory: `frontend`.
   - Install command: `npm ci`.
   - Build command: `npm run build`.
   - Output: `.next` (Vercel detects it automatically).
   - Environment variable for Production and Preview: `BACKEND_URL=https://<your-backend-host>`.
   - Deploy, then open the Vercel URL and check `/`, `/explore`, `/lab` and `/api/py/health`.

**Single-host alternative:** deploy the Docker Compose pair on one VM or a host that supports multi-container deployments. Put a TLS reverse proxy (Caddy, Nginx or the platform ingress) in front of port 3000. Do not expose the backend port publicly unless you also set `CYCLONEX_CORS_ORIGINS` for any direct browser callers.

**Account authentication is required for any public deployment.** This export does not include credentials and the agent did not sign in to a hosting provider. To publish a public preview, sign in directly to the chosen provider, create the service(s) above, and set the environment variables in that provider's dashboard. Do not paste passwords or API tokens into chat.

## 7. Public URL status

No public deployment was created for this export. The live development preview inside Freebuff is private to the signed-in project owner: requests without that session, such as `curl`, get HTTP 403 from the preview gateway. It is useful for review but is not a public URL.

A real public URL requires hosting authentication as described in section 6. Until the services are created and verified in your provider account, no public URL exists.

## 8. External dependencies and limitations

Features that need outbound internet access at runtime:

- **Weather panel and weather layers** — Open-Meteo forecast and marine APIs.
- **Live systems and active track/cone** — GDACS API.
- **Historical replay** — NOAA NCEI IBTrACS CSV (downloaded once, then cached).
- **Satellite layers and historical crops** — NASA GIBS WMS / MODIS Aqua daily composites.
- **Globe base textures, country polygons, sample images** — bundled locally; no network needed.

Features that work offline once Python and Node dependencies are installed:

- Landing page, app shell, bundled globe textures and countries.
- Observation analysis with the bundled samples or an uploaded greyscale IR image (Cloudie checkpoint is bundled).
- Provider registry and `/health`.
- Historical analysis only after the IBTrACS CSV has been downloaded once (or copied into `backend/data/cache/`).

Known blockers and limits:

- Public hosting requires your account authentication; not done here.
- No database or persistent job store; caches are in-process plus files.
- IMD/MOSDAC APIs are not integrated (they need keys/accounts).
- Models are demonstration baselines; see `docs/MODELS.md` and `README.md`.
- Mobile layout and touch gestures were checked only with Chromium touch emulation, not on physical phone hardware.
- Docker image build and external host deployment were not run in the export environment; local extracted-ZIP build and route checks were.

## 9. Validation performed on the exported ZIP (16 December 2026)

- `export/cyclone-x-source.zip` contains 104 files (about 55 MB). `unzip -t` reports no errors. The archive excludes `.git`, `node_modules`, `.next`, `.venv`, `__pycache__`, `*.pyc`, `backend/data/cache`, `.env` files, logs and `tsconfig.tsbuildinfo`.
- The ZIP was extracted to a fresh directory. Required files were present: README, DEPLOYMENT, `.env.example`, lockfile, Docker files, model checkpoint, baseline artifact, textures, country polygons, sample images and docs.
- **Frontend from the extracted copy:** `npm ci` installed 153 packages and `npm run build` passed with `BACKEND_URL=http://127.0.0.1:8100`.
- **Backend from the extracted copy:** a fresh Python 3.12 virtual environment installed CPU PyTorch 2.6.0+cpu and all requirements. The API started with the bundled checkpoint (`model_loaded: true`).
- **Routes and assets:** `/`, `/explore` and `/lab` returned 200. `/textures/earth-blue-marble.jpg`, `/geo/countries.json` and `/samples/ir_nrl_invest96e_2021.png` returned 200 with the expected content types.
- **API through the extracted Next.js proxy:** `/health`, `/providers`, `/config`, `/weather` (India and Bay of Bengal), `/weather/grid`, `/cyclones/active`, active detail, `/cyclones/historical`, historical detail, `/satellite/global`, `/satellite/crop` and `POST /lab/analyze` all returned 200. The bundled Invest 96E sample returned `wind_kt: 33.4` and `model_loaded: true`.
- **First-use download:** the extracted backend downloaded the 12 MB IBTrACS CSV into its own `backend/data/cache/` on the first historical request.
- **Not run here:** Docker image build (no Docker daemon in this environment), deployment to an external host (needs your account login), and physical phone testing.
