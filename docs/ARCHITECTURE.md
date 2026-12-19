# CYCLONE-X Architecture

## Goals and constraints

- Two experiences (**Explore** and **Cyclone Lab**) over one backend.
- Separate AI capabilities with stable contracts. The frontend consumes application-level task outputs, never a model's raw tensor or a vendor-specific payload.
- Replaceable providers: moving from Cloudie/external baselines to CYCLONE-X's own models should be an adapter + registry change.
- Graceful failure: upstream errors become 502 JSON with a source name; cached stale responses are flagged; unavailable scientific fields are explained, not synthesised.
- Lightweight local development: one FastAPI process (CPU PyTorch, no GPU required) and one Next.js process. No database, queue or microservice split in this first demo.

## System view

```
Browser (Next.js App Router, React 19, Tailwind)
  ├─ /                 landing (server component, CSS orbital Earth)
  ├─ /explore          client page: GlobeView + Region/Layer/Live panels + WeatherPanel + CyclonePanel
  └─ /lab              client page: tabs -> ReplayLab (A, C) | ObservationAnalyzer (B) + registry panel
        │  fetch("/api/py/...")  (same-origin)
        ▼
Next.js rewrite  /api/py/:path*  ->  http://127.0.0.1:8000/:path*
        ▼
FastAPI  backend/app/main.py
  ├─ Services (external data, caching, parsing)
  │    net.py      httpx AsyncClient, in-memory TTL cache, stale-on-error disk cache
  │    meteo.py    Open-Meteo forecast/marine APIs, derived shear, weather grid, 24 h trend
  │    ibtracs.py  IBTrACS CSV download/cache, parse, catalogue, find_at
  │    gdacs.py    GDACS events list, event detail, geometry point/polygon parser, cone extraction
  │    gibs.py     NASA GIBS WMS global daily composites + regional historical crops
  └─ Provider registry (backend/app/providers/registry.py)
       identification  -> cloudie_gate_v1
       classification  -> structure_cloudie_v1
       genesis         -> cyclonex_logistic_v0_1
       track           -> cyclonex_ridge_track_v0_1
       intensity       -> cloudie_resnet18_nasa_v1 (still image) / cyclonex_ridge_intensity_v0_1 (track-based forecast)
```

No secrets are required. Environment variables change the CORS origins, IBTrACS URL, registry selection and frontend backend URL. Values read by the app are never committed.

## Frontend design

### GlobeView (`frontend/components/GlobeView.tsx`)
- `globe.gl` is imported dynamically inside `useEffect`, so it never runs during server rendering.
- One instance renders:
  - countries + forecast cones as one polygon layer (`polygonData`, distinguished by `__kind`),
  - weather grid samples + cyclone markers as one point layer (`pointsData`, distinguished by `__kind`),
  - selected marker pulse rings (`ringsData`),
  - cyclone labels (`labelsData`),
  - observed/forecast/model tracks (`pathsData`, solid or dashed).
- Data and accessors are pushed into the instance through effects whenever props change; callbacks are held in a ref to avoid re-initialising the globe.
- A `ResizeObserver` keeps the canvas in step with the container. Cleanup calls the globe destructor and clears the container.
- Orientation controls call `pointOfView({lat, lng, altitude}, ms)` for home/reset/rotate/tilt/zoom. OrbitControls provides free drag rotation and wheel/pinch zoom; pan is disabled to keep the globe centred.
- Texture changes use `globeImageUrl`. Satellite/infrared textures are fetched by the page as blobs through the backend proxy, so an upstream failure can be shown explicitly instead of silently leaving a partial image.

### Explore page
- State: selected region (preset or clicked country), layer, tracks toggle, weather, grid, active systems, selected system detail, satellite texture status.
- Region selection computes a weather bbox for a clicked country from its polygon (with a centre-based fallback for very large or antimeridian-spanning countries) and requests the 8×6 Open-Meteo grid.
- Active systems are requested once; selecting one requests `/cyclones/active/{id}` and focuses the globe on its current position.
- Weather layer overlays use `lib/scales.ts` for colour ramps and legends; the seven layer definitions share one map.
- On mobile (`< lg`) the layout stacks globe → controls → weather; on desktop it is a three-column layout with independent scrolling side panels.

### Lab page
- `ReplayLab` handles Historical and Simulation modes. Simulation is the same replay engine with different explanatory copy, an explicit “no perturbation controls” panel and no satellite crop fetch.
- Storm change resets detail and analysis index; analysis index changes are debounced (160 ms) and fetched with `?at_index=`. Models in the reply always correspond to `analysis_index`; the old result stays visible with a “Recomputing” marker while a new request is in flight.
- Globe layers are derived from the reply only: full best track, actual post-analysis track (green), model track (amber dashed), mean-error circles per horizon, forecast-position dots.
- `ObservationAnalyzer` validates type/size client-side, previews the selected frame, posts multipart form data, and renders accepted/rejected branches. It never computes numbers itself.
- `PredictionCards` is shared by replay and observation modes and renders the three prediction contracts with availability, refusal reason, evidence, uncertainty notes, held-out metrics and optional actual-outcome verification.
- No chart library is used: a small SVG `Sparkline` keeps the bundle small.

### Visual system
- Tailwind with a small palette (`ink`, sky/cyan signal, amber/rose for alerts) and a few component classes (`panel`, `chip`, `btn`, `eyebrow`, `mono`).
- Dark navy/charcoal background, restrained borders, tabular numerals, compact scientific typography. Avoids fake metrics: every number comes from an API response or a computed transform of API data.

## Backend design

### External data services
- `net.py` wraps `httpx.AsyncClient` with retry/backoff, an in-memory TTL cache, and per-key JSON disk cache. If an upstream request fails and a cached copy exists, the cached copy is returned with `stale=True` and the failure is exposed in provenance. Image responses use binary caching.
- `meteo.py` requests one Open-Meteo forecast call and an optional marine call. Derived 200–850 hPa shear is computed from returned wind components; missing values stay `None` and become `available=False` with a reason. Grid requests use Open-Meteo's multi-coordinate form and return eight columns × six rows; the response includes layer ranges for consistent legends.
- `ibtracs.py` downloads the CSV once to `backend/data/cache`, skips the two header lines (header + units), parses ISO times and agency wind fields, caches storms by SID, and returns public track points without exposing raw CSV columns. Severity is derived from the IBTrACS wind column; missing pressure stays `None`.
- `gdacs.py` reads the active event list, then event data and geometry. Geometry contains mixed `Point`, `Polygon` and `Point_Polygon_Point_N` labels. Track points are sorted by index; the observed/forecast boundary is chosen from the track point nearest the current centroid (≤250 km) rather than trusting the episode ID, because the episode ID can be offset by one. Cones are passed through as GeoJSON geometry. A derived movement vector uses the last two observed points.
- `gibs.py` queries the NASA GIBS WMS for MODIS Aqua daily layers. Global textures try the last seven days and reject tiny transparent JPEGs (<25 KB) as missing. Regional crops try the requested date and adjacent days and require at least 8 KB; the actual served date is exposed in `X-CycloneX-Date`.

### Data-kind and time rules
- Every response carries provider/provenance and timestamps. Explore shows `valid_at` (model time) separately from `retrieved_at` (fetch time).
- GDACS is **official advisory data** (`official_observation`); it is never presented as a CYCLONE-X prediction.
- IBTrACS is **historical best-track reanalysis**; the UI calls it an archive and never live.
- GIBS daily composites are labelled as daily polar-orbiter composites, with the image date.
- Lab replay predictions are computed only from best-track rows at or before the analysis index. Later rows are attached as `actual` verification fields. The provider code uses feature/horizon helpers that look backwards in time for inputs.
- The daily historical satellite crop is explicitly marked as context only; it is not fed to Cloudie.

### API contracts

| Route | Response contract (key fields) |
| --- | --- |
| `GET /health` | `status`, `service`, `version`, `disclaimer` |
| `GET /providers` | `tasks{task:{active, providers{slug:{kind, description}}}}`, `model_loaded`, `model_load_error`, `provider_contract`, `disclaimer` |
| `GET /weather` | `location`, `time{valid_at, retrieved_at}`, `parameters[]` (key, label, value, display, unit, available, kind, source, valid_at, min, max, direction_text, unavailable_reason), `trend`, `provenance`, `stale`, `note` |
| `GET /weather/grid` | `bbox`, `grid{cols, rows}`, `points[]` (lat, lon, temperature_c, wind_kmh, wind_direction_deg, precipitation_mm, pressure_hpa, cloud_cover_pct, humidity_pct), `layers`, `valid_at`, `retrieved_at`, `stale` |
| `GET /cyclones/active` | `systems[]` + `provenance{source, url, kind, note}`, `retrieved_at`, `stale` |
| `GET /cyclones/active/{id}` | `current{lat, lon, valid_at, wind_kt, wind_kmh, category, pressure_hpa, pressure_note}`, `movement`, `observed_track[]`, `forecast_track[]`, `cones[]`, `provenance` |
| `GET /cyclones/historical` | `storms[]` summaries + `provenance` |
| `GET /cyclones/historical/{sid}?at_index=` | `meta`, `track[]`, `analysis_indices`, `analysis_index`, `analysis{analysis_point, observed{identification, classification}, predictions{genesis, track, intensity}, provenance, disclaimer}`, `provenance` |
| `POST /lab/analyze` | `data_kind`, `observation`, `identification`, `classification`, `predictions{genesis, track, intensity}`, `provenance`, `disclaimer` |
| `GET /satellite/global?kind=` | JPEG; headers `X-CycloneX-Source`, `X-CycloneX-Layer`, `X-CycloneX-Date`, `X-CycloneX-Stale` |
| `GET /satellite/crop?...` | JPEG; adds `X-CycloneX-Requested-Date` |
| `GET /config` | Public source/provider summary |

Errors:
- `UpstreamError` → HTTP 502 `{error:{type:"upstream_unavailable", source, message}}`.
- Unknown active event / SID → 404 `{error:{type:"not_found", message}}`.
- Invalid bbox / layer / analysis index → 422.
- Upload > 8 MB → 413.
- Unsupported/corrupt image files are handled by the Cloudie analysis result (`ok:false`, status/reason), not with a fake estimate.

### Provider contracts and replaceability

Every provider uses `providers/base.py` helpers (`model_meta`, `now_iso`, `unavailable`) so that all task outputs include the same metadata block:
`provider, model, version, kind, license, source_url, calibrated, notes, metrics, disclaimer`.

Task contracts (also listed by `/providers` under `provider_contract`):
- **identification**: `available`, `class_code`, `class_label`, `confidence`, `confidence_status`, `characteristics`, `model`, plus optional gate/distribution. When the gate rejects a frame, identification is still available with `no_identifiable_cyclone` and a reason.
- **classification**: `available`, `dims{development_stage, structural_organization, eye_presence, cloud_symmetry, convective_organization, intensity_category, trend}`, `model`, `note`; dimensions carry `code`, `label`, `value`, `unit`, `explanation`.
- **genesis**: `available`, `probability`, `probability_percent`, `horizon_hours`, `event`, `threshold_kt`, `validation_at_analysis_time`, `evidence[]`, `uncertainty`, `model`; unavailable has `reason` + `model`.
- **track**: `available`, `current`, `horizons[{hours, valid_at, lat, lon, uncertainty_radius_km, baseline_persistence_error_km, uncertainty_note, actual?}]`, `movement`, `model`, `note`.
- **intensity**: `available`, `current_wind_kt`, `current_wind_kmh`, `horizons[{hours, valid_at, wind_kt, wind_kmh, delta_kt, trend, trend_label, pressure_hpa, pressure_note, uncertainty_kt, baseline_persistence_mae_kt, uncertainty_note, actual?}]`, `model`.

Registry:
- `backend/app/config.py` defines `PROVIDER_REGISTRY` with each task's active provider (env override `CYCLONEX_<TASK>_PROVIDER`) and providers map (kind, description).
- `providers/registry.py` is the only place that composes task outputs for the app. It maps Cloudie analysis into identification/classification and attaches prediction results.
- Note: `/providers` reports intensity's active still-image provider (`cloudie_resnet18_nasa_v1`); track-based forecast intensity is supplied by `cyclonex_ridge_intensity_v0_1`. The registry marks both as registered intensity providers.

### Adding or replacing a model
1. Implement an adapter that accepts the task's defined input (e.g. IBTrACS rows up to the analysis index, or Cloudie analysis dict) and returns the task contract fields plus `model_meta`.
2. Register it under `PROVIDER_REGISTRY[task]["providers"][slug]` with kind and description, and set `active` (or the env var override).
3. Update the registry composition if the adapter's input path differs (for example, a future image-sequence model needs a new observation input contract; this is an explicit adapter, not a silent substitution).
4. No frontend change is needed because the pages only read the stable fields listed above.

### Caching and resilience
- IBTrACS CSV is cached on disk (12 MB); parsed storms are cached in memory per SID.
- Open-Meteo, GDACS and GIBS use TTL caches (net.py) and stale fallbacks; GIBS image blobs are cached; the UI shows "Stale cache" when a stale result is used.
- Cloudie is loaded lazily and once; a load failure sets `model_loaded:false` and stores the error, which `/providers` and Lab surface. Uploads are limited to 8 MB.
- The frontend uses a single `apiGet`/`apiPostForm` client with consistent error parsing. Each data area has loading, empty, error and retry states.

## Deployment notes
- Development: `uvicorn` on 8000, Next on 3000 with rewrites.
- Production-style single host: `npm run build && npm run start`; run uvicorn behind a process manager and set `BACKEND_URL` for the Next server. Reverse-proxy `/api/py/*` or keep the Next rewrite.
- Containerisation is straightforward: backend image with Python 3.12 + CPU PyTorch, frontend image with Node 20+, mount or copy `backend/data`.
- No database is needed for the demo; a future job store can be added behind existing async endpoints without changing contracts.

## Security and safety
- No API keys are present; uploads are size-limited and parsed by Pillow through the gate before inference.
- HTML injected into globe tooltips is escaped in `GlobeView`.
- All scientific outputs are labelled experimental/observed/official/historical. The disclaimer is returned by the API and shown on the landing page and Lab.
