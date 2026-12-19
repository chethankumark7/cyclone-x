# Data Sources

CYCLONE-X uses only keyless public sources in this demo. Every product keeps its source, observation/valid time, retrieval time and data kind. No source is described as live unless it is an active advisory feed.

| Domain | Source | Access used | License / attribution | Kind shown in UI |
| --- | --- | --- | --- | --- |
| Current weather & 24 h trend | Open-Meteo Forecast API | `https://api.open-meteo.com/v1/forecast` JSON, keyless | CC BY 4.0 — attribution to Open-Meteo | Model analysis / model forecast |
| Sea-surface temperature, waves | Open-Meteo Marine API | `https://marine-api.open-meteo.com/v1/marine` JSON, keyless | CC BY 4.0 — attribution to Open-Meteo | Model analysis (ocean presets only) |
| Active tropical cyclones | GDACS (UN/EC JRC) | `EVENTS4APP` list + `geteventdata` + `polygons/getgeometry`, JSON | GDACS public data, attribution required | Official observation + official forecast track/cone |
| Historical best tracks | NOAA NCEI IBTrACS v04r01 (`last3years` list) | CSV download, cached in `backend/data/cache/ibtracs_last3years.csv` | NOAA NCEI open data; cite Knapp et al. / IBTrACS | Historical best-track observation / archive |
| Global satellite composites | NASA GIBS WMS (MODIS Aqua) | `MODIS_Aqua_CorrectedReflectance_TrueColor`, `MODIS_Aqua_Cloud_Top_Temp_Day` JPEG via WMS | NASA EOSDIS/GIBS; attribution to NASA | Daily satellite composite |
| Historical satellite crop | NASA GIBS WMS (same MODIS Aqua true colour) | Regional WMS GetMap crop for the analysis date (± adjacent days) | Same as above | Daily satellite composite (context) |
| Geospatial boundaries | Natural Earth 1:110m country polygons | Pre-processed to `frontend/public/geo/countries.json` (177 features: name, centre, geometry) | Natural Earth, public domain | Reference geometry |
| Base globe texture | NASA Blue Marble / topography imagery | Bundled under `frontend/public/textures/` (Blue Marble, night lights, topology) | NASA imagery, public domain; distributed with globe examples | Base map |
| Cloudie checkpoint | Hugging Face `Anlea/cloudie-weights`, run `nasa-resnet18-20261121T180837Z-1795284517431658868-03243d0d` | `checkpoint.pt` (about 45 MB) + `metrics.json` stored in `backend/data/models/cloudie/` | MIT (Cloudie code and published weights, github.com/AnleaMJ/cloudie) | Experimental model |
| Bundled IR samples | Naval Research Laboratory (NRL) Infrared-Gray public-domain imagery | One approved Invest 96E PNG in `backend/data/samples/` and `frontend/public/samples/` | U.S. Government public domain | Real infrared sample frames |

## Open-Meteo

**Endpoint parameters used** (see `backend/app/services/meteo.py`):
- Current: `temperature_2m`, `relative_humidity_2m`, `wind_speed_10m`, `wind_direction_10m`, `surface_pressure`, `precipitation`, `cloud_cover`, `visibility`, `wind_speed_850hPa`, `wind_direction_850hPa`, `wind_speed_200hPa`, `wind_direction_200hPa`, `relative_humidity_700hPa`.
- Hourly (24 h): `temperature_2m`, `precipitation`, `wind_speed_10m`, `cloud_cover`.
- Marine (ocean presets only): `sea_surface_temperature`, `wave_height`.
- Wind units are requested as km/h for the app; vertical wind shear is computed from the 200 hPa and 850 hPa wind vectors and returned in m/s. It is model-derived, not a measured sounding.
- Grid: the same current variables requested for a list of 48 coordinates (8 columns × 6 rows) in one Open-Meteo multi-coordinate request. Grid points are model cells, not stations. Pressure can be low at high-altitude grid cells (for example ~700 hPa over the Tibetan Plateau) because it is surface pressure, not sea-level pressure.
- Missing values stay `null`; the API returns `available:false` and an explanation. Marine fields on land presets are not requested and are shown as unavailable with the reason.

**Time semantics**: `time.valid_at` comes from Open-Meteo's `current.time` (model time, UTC); `time.retrieved_at` is when CYCLONE-X fetched it. `time.kind` is model analysis; hourly trend values are short-range model forecast. Open-Meteo values are not station observations.

**Fallback**: responses are cached in memory; on upstream failure a cached response is returned with `stale:true` and shown as "Stale cache". If nothing is cached, the API returns 502 and the panel offers Retry.

**Why not IMD API**: IMD's public forecast API requires an API key that was not available in this environment. No IMD values are fabricated or substituted. Adding IMD behind the same weather contract is a roadmap item.

## GDACS active tropical cyclones

- List: `https://www.gdacs.org/gdacsapi/api/events/geteventdata?eventlist=EVENTS4APP` filtered to tropical cyclones; event detail: `.../geteventdata?eventtype=TC&eventid=<id>`; geometry: `.../polygons/getgeometry?eventtype=TC&eventid=<id>&episodeid=<episode>`.
- Event names are prefixed "Tropical Cyclone" in the feed (for example `Tropical Cyclone BERTRAND-27`); the app keeps the official name text.
- **Geometry parsing**: geometry features carry labels such as `Point_Polygon_Point_N`. Points with index are sorted as track points. Because the GDACS episode ID can be one higher than the last observed point index, the observed/forecast boundary is set to the track point nearest the current centroid (within 250 km); points after it are labelled official forecast. Cones are GeoJSON Polygon/MultiPolygon geometries passed to the globe as translucent amber polygons.
- Current wind is converted from GDACS km/h to knots (÷ 1.852) and grouped into the same knot categories used elsewhere. Central pressure is not present in the geometry/detail used, so it displays "Not supplied" with an explanation. Alert level and source (RSMC/JTWC) are shown as supplied.
- Movement is derived from the last two observed track points (great-circle bearing and speed) and labelled as derived.
- GDACS calls can be slow (the backend uses a 30 s timeout and stale fallback). When the active list is empty the UI says so; it does not show historical storms as live.

## NOAA NCEI IBTrACS v04r01

- Source file: `https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.last3years.list.v04r01.csv` (about 12 MB).
- The CSV has two header lines (column names, then units); parsing starts after both. Times are ISO UTC (6-hourly or 3-hourly best-track fixes). Wind preference is `WMO_WIND`, then `USA_WIND`, then other agency fields. Pressure uses `WMO_PRES`/`USA_PRES`/`TOKYO_PRES` where present. Missing values are `None`.
- The last-3-years file contains 305 named storms (37 North Indian Ocean entries including UNNAMED at the time of capture). The catalogue endpoint loads up to 200 systems per request (max 200); the 200-row view returned 13 North Indian Ocean named systems (2023–2026), including Remal, Mocha, Biparjoy, Dana, Tej, Fengal and Michaung. IBTrACS 2026 coverage in this file is sparse.
- **Historical, not live**: best tracks are reanalysis, sometimes revised after the event. Lab labels the analysis point as "Historical observation, not a model output" and never calls it real-time.
- **Analysis indices**: only points with a later row to verify against are offered (`0..len-2`). A model prediction is available only when its history requirement is met (for example genesis needs at least 12 h of earlier track; track needs a prior fix 6–18 h before; intensity needs 12 h of earlier wind history). Unavailable predictions return a reason.
- **Verification**: later best-track rows are used only to fill `actual` fields after a prediction is computed. The globe draws actual post-analysis points in green and model points in amber.

## NASA GIBS

- WMS endpoint: `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi`.
- Global textures: 2048×1024 JPEG, EPSG:4326, layers `MODIS_Aqua_CorrectedReflectance_TrueColor` (true colour) and `MODIS_Aqua_Cloud_Top_Temp_Day` (day cloud-top temperature, used as an infrared-proxy display layer). The backend tries today and the previous six days because daily layers lag; tiny transparent JPEGs (<25 KB) are treated as missing and the response reports the actual served date.
- Historical crop: 640×640 JPEG, ±11° around the analysis point, `TIME=<YYYY-MM-DD>`. If the requested day has no data at that location, adjacent days (±1, ±2) are tried and the served date is returned in `X-CycloneX-Date`. Polar-orbiter daily composites commonly have swath gaps; the UI notes this and shows the image as context, not as model input.
- **Why not geostationary IR**: GIBS geostationary IR layers (for example Himawari/GOES) are colour-enhanced products, not greyscale IR window fields. Cloudie's gate is designed for greyscale IR frames and rejects colour-enhanced imagery; therefore geostationary colour products are not used as model input.
- **Why not IMD satellite pages**: current IMD INSAT-3DS pages are annotated images (header, lat/lon grid, coastlines, temperature scale). They are real current satellite products but not clean single-channel greyscale frames, so passing them to Cloudie would be outside its validated input domain. They are not integrated in this demo.

## Bundled samples

- `ir_nrl_invest96e_2021.png` — NRL Infrared-Gray image of EP96 INVEST, 2021-09-07 12:26 UTC (~30 kt per the source). The gate accepts it; Cloudie returns about 33.4 kt. Used as the default real sample.
- `ir_nrl_talas_20220924.png` — weaker real IR frame (Talas, 2022-09-24). The gate rejects it (low symmetry and cold-core concentration); demonstrates the refusal path.
- `ir_himawari_wp_20261110.png` — colour-enhanced frame. The gate rejects it as colour-enhanced; demonstrates the input-domain guard.
- Copies live in `backend/data/samples/` for backend tests and `frontend/public/samples/` so the browser can load them without exposing backend files.

## Caching, timestamps and freshness

| Data | Cache | Stale behaviour |
| --- | --- | --- |
| IBTrACS CSV | Disk file in `backend/data/cache/`; parsed storms cached in memory | If download fails and file exists, file is used; `/cyclones/historical` reports `stale` |
| Open-Meteo / marine | In-memory TTL keyed by URL; JSON disk snapshot fallback | Old cached value returned with `stale:true`; UI shows "Stale cache" |
| GDACS list/detail | In-memory TTL + disk fallback | Stale flag in provenance; UI shows "Stale cache" |
| GIBS textures/crops | In-memory binary cache + disk fallback | `X-CycloneX-Stale: 1`; UI legend/note shows failure if no cached image |
| Cloudie | Loaded once per process | Load failure reported in `/providers`; `/lab/analyze` returns error |

No attempt is made to combine observations with different timestamps into one field. For example, the historical satellite crop is displayed with its own date and is not merged with the best-track point; the daily infrared globe composite is a display layer and is never passed to the model.

## Formats not yet ingested

The architecture leaves room for NetCDF/HDF/GeoTIFF/GRIB ingestion, but this first demo does not parse those formats. ERA5, MOSDAC INSAT-3D/3DR Level-1/Level-2 products, IMD gridded rainfall and NWP GRIB fields require either account access, larger downloads or new parsers, and are listed in the roadmap rather than simulated.
