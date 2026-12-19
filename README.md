**Public research deployment** — Follow the [Render guide](docs/RENDER_DEPLOYMENT.md). The single Docker service supersedes older hosting instructions below.

# CYCLONE-X

**Windows V2** — Run `.\start-cyclonex.ps1` and open [the local workstation](http://localhost:3000). See [CX-V2-001](docs/CX-V2-001.md) for current features, limits and tests. The prototype notes below describe the earlier build.

**Observe the Earth. Understand the atmosphere. Anticipate the storm.**

CYCLONE-X is a working tropical-cyclone intelligence demonstration for **SIH26070**. It has two experiences:

1. **Explore** — a real, rotatable 3D Earth with country selection, weather layers, NASA daily satellite composites and official active-storm tracks from GDACS.
2. **Cyclone Lab** — a scientific analysis laboratory with historical IBTrACS replay, greyscale-infrared observation analysis (Cloudie), and three separately labelled experimental prediction modules (genesis, track, intensity).

> **Research demonstration only.** CYCLONE-X is not an operational warning service. Do not use it for life-safety, navigation or emergency decisions. Every product shows its source, timestamp and data kind. Unsupported inputs return explicit refusal reasons instead of numbers.

| Explore Earth — India weather | Cyclone Lab — real IR sample |
| --- | --- |
| ![Explore Earth](qa/explore-india.png) | ![Observation analysis](qa/lab-observe-sample.png) |

| Historical replay (Remal 2024) | Active system on the globe |
| --- | --- |
| ![Cyclone Lab historical](qa/lab-historical-full.png) | ![Active cyclone](qa/explore-cyclone.png) |

## What works in this first demonstration

### Experience A — Explore the Earth
- **Landing page** with the CYCLONE-X identity, the three-line mission, capability summary, data-source strip and **Enter Experience** action.
- **Genuine 3D globe** built with `globe.gl` + Three.js (`frontend/components/GlobeView.tsx`): free mouse/touch rotation, scroll/pinch zoom, city/country polygons, and smooth `pointOfView` transitions.
- **Orientation controls**: rotate left/right, tilt up/down, zoom in/out, reset orientation and home/global view.
- **Regions**: India (priority, zoomed on Bay of Bengal / Arabian Sea / Indian Ocean context), Bay of Bengal, Arabian Sea, Indian Ocean, global view. Any of the 177 country polygons can also be clicked.
- **Weather panel** tied to the selected location: temperature, relative humidity, wind speed/direction, surface pressure, precipitation, cloud cover, sea-surface temperature, significant wave height, 200–850 hPa vertical wind shear, 700 hPa moisture, visibility; gauges and 24 h hourly sparklines. Marine fields are requested only for ocean presets. Unavailable fields say so.
- **Working layers**: Blue Marble base, NASA MODIS Aqua true colour, NASA MODIS Aqua cloud-top-temperature composite, and Open-Meteo model grids for temperature, wind, precipitation, surface pressure and cloud cover (48 sampled cells, colour scaled, with legend, unit and valid time). Cyclone tracks and cones can be switched on/off.
- **Live cyclone monitoring** from GDACS: active system list, current observed position/wind/category/report time, derived movement, observed track, official forecast track, official forecast cone, and source attribution. GDACS currently reports no central pressure for these events, so the panel says “Not supplied”.

### Experience B — Cyclone Lab
- **Mode A — Historical analysis**: 13 North Indian Ocean systems from the last three years (plus all-basin search; 200 systems loaded per request from the 305-storm IBTrACS archive). Storm picker with quick picks, historical best-track globe (full track, actual post-analysis track, experimental model track with mean-error circles), analysis-time slider, observed state at the analysis point, NASA GIBS daily true-colour crop for context, and three prediction cards with realised-outcome verification.
- **Mode B — Observation analysis**: drag/drop or choose a greyscale infrared image (up to 8 MB), or load one of three real bundled samples. Cloudie runs through the gate and ResNet-18 intensity head. Results show the wind estimate, wind-based category, uncalibrated confidence, gate diagnostics, identification, seven separate classification dimensions, auxiliary five-class head distribution, model provenance, and explicit refusal reasons for genesis/track/intensity.
- **Mode C — Simulation / historical replay**: step-by-step replay of historical storms with model-vs-reality comparison. Environmental perturbation sliders are intentionally **not** offered; the page explains that the statistical baselines do not ingest SST/shear/moisture, so such controls would not represent a physically valid simulation.
- **Model registry panel** listing the active provider and alternatives for each task. The frontend never names a model in its request.

## Tech stack and decisions

| Layer | Choice | Why |
| --- | --- | --- |
| Frontend | Next.js 16.5.2 (App Router), React 19.3.1, TypeScript, Tailwind CSS 3.4.17 | Server-rendered shell, one app for both experiences, simple same-origin API proxy |
| 3D globe | `globe.gl` 2.46.2 + Three.js 0.187.0 | Open-source MIT/BSD stack, no token or paid map subscription, easy polygons/points/paths/rings, smooth camera control |
| Backend | Python 3.12, FastAPI 0.168.1, httpx | Small typed API service, async upstream calls, easy to host model adapters |
| AI runtime | PyTorch 2.6.0 CPU, torchvision 0.21.0, NumPy | Cloudie checkpoint runs locally on CPU; internal baselines are plain NumPy ridge/logistic artifacts |
| Data | Open-Meteo, GDACS, NOAA IBTrACS, NASA GIBS | All keyless and public; no API key is stored in the project |

CesiumJS was considered for the globe but rejected for this demo because it adds substantial bundle size and ion token friction. Deck.gl alone does not provide the globe camera/controls. `globe.gl` covers the required interaction and layers with a smaller footprint. Details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Quick start

### 1. Backend (port 8000)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate             # Windows: .venv\Scripts\activate
# CPU-only machine (recommended for this demo):
pip install torch==2.6.0 torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Required local assets (already present in this workspace):

| Asset | Path | If missing |
| --- | --- | --- |
| IBTrACS last-3-years CSV | `backend/data/cache/ibtracs_last3years.csv` | Downloaded automatically on first use from NOAA NCEI (about 12 MB) |
| Cloudie checkpoint | `backend/data/models/cloudie/checkpoint.pt` | Download `checkpoint.pt` (+ `metrics.json`) from Hugging Face `Anlea/cloudie-weights`, run `nasa-resnet18-20261121T180837Z-1795284517431658868-03243d0d` |
| CYCLONE-X baseline artifact | `backend/data/models/cyclonex_ridge.json` | Run `backend/.venv/bin/python backend/scripts/train_cyclonex_models.py` (needs the IBTrACS CSV) |
| Sample infrared images | `backend/data/samples/` and `frontend/public/samples/` | See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) |

Check it:

```bash
curl http://127.0.0.1:8000/health
curl "http://127.0.0.1:8000/weather?lat=22&lon=79&name=India&ocean=false"
curl http://127.0.0.1:8000/providers
```

OpenAPI docs: `http://127.0.0.1:8000/docs`.

### 2. Frontend (port 3000)

```bash
cd frontend
npm install
npm run dev        # http://localhost:3000
# production preview:
npm run build && npm run start
```

Next.js rewrites `/api/py/*` to `http://127.0.0.1:8000/*` (override with `BACKEND_URL`). The browser only talks to the Next server, so there are no cross-origin issues. If you expose the Next **dev** server through a different hostname, add that hostname to `allowedDevOrigins` in `next.config.ts`; the production server does not need it.

### 3. Verification commands

```bash
# backend syntax check
backend/.venv/bin/python -m compileall -q backend/app

# frontend typecheck and production build
cd frontend && npx tsc --noEmit && npm run build
```

## API summary

All endpoints are application-level contracts. External failures return HTTP 502 with `{ "error": { "type": "upstream_unavailable", "source", "message" } }`; missing items return 404; invalid input returns 413/422.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Service status and disclaimer |
| GET | `/providers` | Model registry, active providers, load status, contract field lists |
| GET | `/weather?lat&lon&name&ocean` | Open-Meteo model fields + marine fields + 24 h hourly trend |
| GET | `/weather/grid?lat_min&lat_max&lon_min&lon_max&cols&rows` | Sampled model grid for the five weather layers |
| GET | `/cyclones/active` | GDACS active tropical cyclones |
| GET | `/cyclones/active/{event_id}` | Current observed point, observed track, official forecast track, cone, movement |
| GET | `/cyclones/historical?limit` | IBTrACS historical catalogue |
| GET | `/cyclones/historical/{sid}?at_index` | Track + analysis at the selected point (observed state + three predictions + verification) |
| POST | `/lab/analyze` | Multipart greyscale IR image → gate, Cloudie wind, identification, classification, refusal reasons |
| GET | `/satellite/global?kind=truecolor\|infrared` | Latest available MODIS Aqua daily global composite (JPEG) |
| GET | `/satellite/crop?lat&lon&date&kind` | Regional daily MODIS Aqua crop for historical context (JPEG) |
| GET | `/config` | Public data/provenance summary |

Data-kind labels are distinct: `official_observation` / official advisory (GDACS), `historical_best_track_observation` (IBTrACS), `model_analysis` (Open-Meteo), `daily_satellite_composite` (GIBS), `experimental_model_analysis` (Cloudie), and `internal_model_prediction` (CYCLONE-X baselines).

## Models in one table

| Task | Active provider in this demo | Kind | Held-out evidence |
| --- | --- | --- | --- |
| Identification | `cloudie_gate_v1` (Cloudie IR gate + ResNet-18 wind grouping) | External pretrained + gate | Gate is a rule-based screen; no independent accuracy benchmark reproduced here |
| Classification | `structure_cloudie_v1` (gate features + wind grouping) | Derived from pretrained | Descriptive structural features; not trained multi-label accuracy |
| Genesis (24 h, ≥34 kt) | `cyclonex_logistic_v0_1` | Internal baseline trained here | AUC 0.835, Brier 0.156, accuracy 0.772 at 0.5 (n_test 1854, 2025+) |
| Track (+24/+48 h) | `cyclonex_ridge_track_v0_1` | Internal baseline trained here | Mean position error 211.7 km vs persistence 222.5 km (+24 h); 490.4 vs 542.1 km (+48 h) |
| Intensity (+24/+48 h wind) | `cyclonex_ridge_intensity_v0_1` for forecast; `cloudie_resnet18_nasa_v1` for current still-image wind | Internal baseline + external pretrained | MAE 11.04 kt vs persistence 12.48 kt (+24 h); 17.58 vs 19.81 kt (+48 h) |

No pressure forecast is produced. Single uploaded images never produce genesis/track/intensity predictions. Full details, licenses, inputs and refusal rules: [docs/MODELS.md](docs/MODELS.md).

## Five-minute demonstration workflow

1. Open `/` → read the mission → press **Enter Experience**.
2. On **Explore**, start on India. Point out the highlighted boundary, rotated globe and the **Atmosphere · Model analysis** panel (valid time vs retrieved time, values and units, unavailable marine fields on land).
3. Switch to **Bay of Bengal** → sea-surface temperature and wave height appear; press **Temperature** or **Wind** to draw the 48-cell Open-Meteo overlay; try **Satellite** and **Infrared** for real NASA daily composites.
4. Press **Home / global view**, then **Rotate** and **Zoom** buttons (or drag/scroll) and **Reset orientation**.
5. Click **Tropical Cyclone BERTRAND-27** in *Live systems* → the globe zooms to the official observed track (blue), official forecast (amber dashed) and GDACS cone; the panel shows wind, position, movement, report time and forecast points. State clearly that this is official GDACS advisory data, not a CYCLONE-X forecast.
6. Open **Cyclone Lab → Historical analysis**. Remal 2024 loads with the analysis slider at the tropical-storm stage. Show the model track card vs actual outcome (+24 h error 104 km for this point, from the actual snapshot), the intensity card (+24 h 41.4 kt predicted vs 60 kt actual), and the observed-state panel. Drag the timeline to an early depression point to show genesis becomes available (for example Remal index 5: 35.9 %; realised outcome did not reach 34 kt within 24 h).
7. Switch to **Observation analysis** → click **Real IR sample · Invest 96E**. Show gate acceptance, 33.4 kt estimate, 56.7 % uncalibrated confidence, class-head disagreement (SCS 24.8 % vs wind-based depression), seven classification dimensions, and the three prediction cards explaining why they refuse. Then click **Weak / flat frame · Talas** to show the gate rejects with no wind number.
8. Switch to **Simulation / replay** → choose **Mocha 2023**, move the analysis slider, show the model-vs-reality replay and the explicit “no environmental perturbation controls” note.
9. Scroll to the **Model registry** panel: every task has stable contracts; planned internal providers sit beside the active ones.

## Verification record

Checked in this workspace:

- Backend smoke tests against the running API: `/health`, `/providers`, `/weather` (India and Bay of Bengal), `/weather/grid` (48 points), `/cyclones/active`, active detail for `1001353`, historical catalogue and detail for `2024145N14087` (including early index with genesis available), `/lab/analyze` for accepted and rejected samples, `/satellite/global`, `/satellite/crop`.
- Model training script ran successfully; metrics are embedded in `backend/data/models/cyclonex_ridge.json` and displayed in the UI.
- `npx tsc --noEmit` and `npm run build` pass (Next.js 16.5.2). `next start` serves `/`, `/explore`, `/lab`, and the `/api/py/*` proxy.
- Browser checks at a desktop viewport (1024 px) using the production server: landing page, Explore (India weather, temperature overlay, Bay of Bengal ocean fields, NASA true-colour satellite layer, Home view, rotate/tilt controls, live BERTRAND detail), and all three Lab modes (Remal historical replay, real accepted IR sample, rejected Talas sample, Mocha simulation with quick pick and slider).
- Phone layout and touch checks with a mobile-emulated browser viewport (390×844 and 360×740, touch events enabled): no horizontal overflow; header brand and links stay on one line; sticky header remains after scrolling; one-finger touch drag rotates the globe, two-finger pinch zooms, and a globe drag does not scroll the page; region preset taps load ocean fields; live-system and observation results scroll into view; the observation sample returns 33.4 kt on the mobile flow. Layout screenshots: `qa/mobile-explore-after.png`, `qa/mobile-lab-observe-scroll.png`.

Not verified:

- **Physical phone or tablet hardware**: no physical device is connected to this environment, so real-hardware testing (iOS/Android browser engines, actual touch drivers, notches, keyboard insets) was not done. The mobile checks above used Chromium touch emulation.
- Lab observation result layout under a real mobile browser address bar (dynamic viewport height changes) — the CSS uses a single-screen layout on mobile and was checked at fixed 390×844 and 360×740 viewports.
- Mouse-drag orbit and scroll-wheel zoom were not driven by an automated pointer test; the camera controls, Home and rotation buttons were used in the browser.
- Lint: no ESLint configuration is included in this first cut; TypeScript strict checking and the production build pass.
- Live behaviour is inherently date-dependent: GDACS active systems, Open-Meteo values and the latest GIBS composite change over time. The numbers in the screenshots are from 16 December 2026 UTC.

## Known limitations and blockers

- **IMD / MOSDAC**: not integrated. The public IMD API needs an API key that is not available here; MOSDAC INSAT-3D/3DR products need account access. Explore uses Open-Meteo model fields; no IMD values are claimed.
- **INSAT imagery**: current IMD satellite pages are annotated (header, grid, coastlines) and GIBS geostationary IR products are colour-enhanced, so they fail the greyscale IR gate. The demo uses a real NRL Infrared-Gray sample for accepted inference and documents the input domain.
- **Historical models are statistical baselines**, not numerical weather prediction or deep temporal models. They use only best-track position/wind history and do not ingest SST, shear, moisture, ocean heat or satellite sequences. Their uncertainty values are mean held-out errors, not calibrated cones/intervals.
- **Environmental fields in Lab replay**: no historical SST/shear/moisture is joined to the replay, so none is shown; scenario sliders are disabled.
- **Satellite daily composites** are polar-orbiter MODIS Aqua daily layers, not live full-disk geostationary imagery; they can contain swath gaps (visible as black wedges in the historical crop).
- **Cloudie** is a single-frame experiment. Its class-head probabilities can disagree with the regressed wind because the head is a five-class classifier; the interface shows both and uses the regressed wind for the category. Confidence is Monte Carlo dropout spread, not calibrated probability.
- **Pressure**: GDACS does not expose central pressure for the active events; no pressure forecast model is integrated.
- **IBTrACS coverage**: the 200-row catalogue view returns 13 North Indian Ocean named systems, and 2026 rows are sparse; the UI labels it as a historical archive, never live.
- **No database/persistence**: caches are in-process plus JSON files under `backend/data/cache`. Upstream failures fall back to stale cached responses where available and are flagged `stale`.

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — components, data flow, provider contracts, registry, adding a model, deployment.
- [Data sources](docs/DATA_SOURCES.md) — every source, license/attribution, access method, timestamps, caching, quirks and alternatives investigated.
- [Models](docs/MODELS.md) — Cloudie, gate thresholds, internal baselines, metrics, inputs/outputs, refusal rules, licenses.
- [Roadmap](docs/ROADMAP.md) — remaining work and how CYCLONE-X models replace the current providers without frontend changes.
- [Export and deployment](DEPLOYMENT.md) — source ZIP contents, local run, build settings, environment variables, Docker package and hosting recommendation.

## Repository layout

```
backend/
  app/
    main.py               FastAPI entrypoint and stable API routes
    config.py             paths, upstream URLs, provider registry
    categories.py         knot categories, compass labels
    services/             net, meteo, ibtracs, gdacs, gibs
    providers/            base contracts, features, cloudie gate + intensity, identification,
                          classification, genesis, track, intensity_pred, registry
  scripts/train_cyclonex_models.py
  data/                   cache (IBTrACS), models (Cloudie + ridge artifact), samples
  requirements.txt
frontend/
  app/                    landing, /explore, /lab, layout, globals.css
  components/             GlobeView, WeatherPanel, CyclonePanel, Sparkline, SiteNav, lab/*
  lib/                    api client, shared types, scales, helpers
  public/                 textures, countries.geojson-style data, bundled samples
docs/                     architecture, data sources, models, roadmap
qa/                       browser screenshots captured during verification
```

## Attribution

NOAA NCEI IBTrACS v04r01; GDACS (UN/EC JRC); Open-Meteo (weather and marine APIs; CC BY 4.0 attribution); NASA GIBS / NASA EOSDIS (MODIS Aqua imagery); NASA Blue Marble imagery; Natural Earth boundaries; Cloudie (MIT, AnleaMJ/cloudie and Hugging Face `Anlea/cloudie-weights`); NRL Infrared-Gray public-domain sample images; globe.gl (MIT), Three.js (MIT), Next.js (MIT), FastAPI (MIT), PyTorch (BSD-3-Clause), NumPy (BSD-3-Clause).
