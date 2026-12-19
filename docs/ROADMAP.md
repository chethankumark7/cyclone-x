# CYCLONE-X Roadmap

This first demonstration is a working vertical slice. The goal is to strengthen data, models and evaluation without changing the product contracts.

## Immediate next steps (after the first demo)

1. **Independent model validation**
   - Build a held-out evaluation set of clean greyscale IR frames with official intensity labels (IBTrACS/agency best track, storm-centred, day and night) and report MAE, bias and category confusion for Cloudie and future internal models.
   - Calibrate confidence (temperature scaling / conformal intervals) and replace the current “uncalibrated” labels with measured coverage. Until then, keep them labelled uncalibrated.
   - Add verification dashboards across many storms and analysis times, not just single points.
2. **Environmental inputs for Lab**
   - Add an environmental data provider contract (SST, 200–850 hPa shear, 700 hPa moisture, ocean heat content).
   - For historical replay, use a reanalysis source (for example ERA5 or a keyless archive where suitable) and record the source/time of each field.
   - Only after a model actually consumes these fields, expose scenario controls in Simulation; label them as model sensitivity experiments, not physically consistent forecasts.
3. **Indian data sources**
   - Add IMD forecast API integration when a key is available, behind the existing weather provider interface, with a comparison mode against Open-Meteo.
   - Add MOSDAC INSAT-3D/3DR ingestion (clean greyscale IR/TIR1 channel, preferably storm-centred crops or Level-2 products) and evaluate against the Cloudie gate.
   - Investigate whether IMD satellite pages can be obtained without overlays or with documented calibration; do not feed annotated RGB images to the model.
4. **Stronger prediction models**
   - Replace ridge/logistic baselines with internally trained temporal models (for example sequence CNN/ConvLSTM/Transformer on IR sequences, or gradient-boosted models with environmental features).
   - Track: evaluate against persistence, climatology-persistence and, where permitted, operational/public NWP/AI model outputs (for example ECMWF open products, GraphCast/Pangu-style models). Keep the adapter interface and report provenance.
   - Intensity: multi-frame IR sequence plus environmental features; add pressure prediction only with a validated pressure target.
   - Genesis: satellite + environmental hybrid, with positive/negative disturbance labels and 12/24/48 h windows.
5. **Data engineering**
   - Add NetCDF/HDF/GeoTIFF/GRIB readers with coordinate/projection validation, unit normalisation, missing-value masks and time alignment.
   - Add scheduled ingestion and cache warming (IBTrACS, GDACS polling, GIBS date checks) instead of on-demand downloads.
   - Add observation timestamp and platform metadata to every satellite layer; align satellite overpass time with best-track time explicitly where possible.
6. **Product and QA**
   - Add ESLint/format configuration and unit tests for gate, parsers, feature builders and provider contracts.
   - Automated browser tests for the journey, mobile/touch viewports, keyboard access and reduced-motion behaviour.
   - Improve error-state testing (upstream timeouts, stale caches, Cloudie load failure) and add observability/logging.
   - Add an ensemble/track visualisation when a probabilistic model is integrated; keep “mean error radius” distinct from a calibrated cone.

## Longer-term architecture

- **Internal model registry and versioning**: store model cards (training data, metrics, intended use, limitations) beside provider entries; expose them in `/providers` and the Lab.
- **Asynchronous inference**: if models become heavy (multi-frame, GPU), move inference behind a job queue with the same task contracts; the frontend polls or streams progress.
- **Experiment tracking**: log training configs, seeds and artifacts so metrics shown in the UI are traceable to a run.
- **Deployment**: container images, health checks, reverse proxy/TLS, and a GPU inference service if needed; keep keyless sources and env-based configuration.
- **Geographic expansion**: extend selected-country weather and active-storm coverage globally (architecture already supports any Natural Earth country and GDACS event); prioritise North Indian Ocean views without hard-coding them.

## Known blockers to track

- IMD API key and MOSDAC account access are unavailable in this environment.
- Clean greyscale geostationary IR frames for recent Indian Ocean storms are not directly available from the investigated keyless pages; NRL and NOAA CLASS/other archives are candidates for a curated training/evaluation set.
- Daily MODIS Aqua true-colour composites have orbital gaps and are not geostationary snapshots; they are context imagery only.
- Statistical baselines lack environmental inputs; do not add sliders that imply otherwise.

## Definition of done for replacing a provider

- Implements the existing task contract and model metadata.
- Has documented validation on held-out data with metrics comparable to the current provider.
- Has an explicit input adapter and declared limitations.
- Is registered in the provider registry; the frontend needs no code change.
- Old provider remains selectable for comparison until the new one is at least as good.
