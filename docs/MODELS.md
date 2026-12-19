# Models and AI Providers

CYCLONE-X separates five tasks. They are independently callable, carry model metadata and a disclaimer, and can be replaced through the registry without changing the frontend. Nothing here is presented as an official warning product.

## 1. Identification — Cloudie IR gate + wind grouping

**Active provider:** `cloudie_gate_v1` (kind: external pretrained + gate)

### What it does
Given one greyscale infrared image, the provider answers: is there an organized tropical cyclone signature, and what intensity group does the estimated wind fall in?

1. **Input validation** (`cloudie_intensity.py`): Pillow opens the file; size, mode and format are recorded. Non-image or corrupt files return `ok:false` with an error, not an exception page.
2. **Gate** (`cloudie_gate.py`, vendored MIT logic from Cloudie upstream with configuration values): the frame is cropped/resized and screened for colour enhancement, flatness, radial symmetry, cold-core concentration, eyewall contrast and eye contrast. Polarity is chosen from the frame (cold cloud bright vs dark). Thresholds live in `GATE_CONFIG`: minimum standard deviation 0.02, symmetry 0.45, cold concentration 0.36, wall contrast 0.45, cold radius 0.45, cold tail 0.25, eye radius 0.12, eyewall outer 0.32, outer 0.55/0.95, radial bins 8, greyscale tolerance 0.08, concentration reference 0.75, dropout std limit 50 kt.
3. **If rejected**: no wind estimate is computed. Identification returns `class_code: "no_identifiable_cyclone"`, `class_label: "No identifiable tropical cyclone"`, a reason listing the failed gate checks and the gate feature values. Classification and all three predictions return `available:false` with reasons.
4. **If accepted**: the Cloudie checkpoint runs on CPU.
   - Checkpoint: `backend/data/models/cloudie/checkpoint.pt` (about 45 MB), from Hugging Face `Anlea/cloudie-weights`, run `nasa-resnet18-20261121T180837Z-1795284517431658868-03243d0d` (NASA dataset, ResNet-18, 1 frame, dropout 0.3, 5 class head, `norm_mean 64.41`, `norm_std 56.94`, class edges 17/34/48/64/91 kt). The state dict loads with `strict=True` under `backbone` (ResNet-18 regressor) and `class_head`.
   - Preprocessing: greyscale field resized to 366×366, z-score normalized with training statistics. 16 Monte Carlo dropout passes produce mean wind (kt) and spread (`uncertainty`).
   - Output wind is grouped with CYCLONE-X knot categories (17 / 34 / 48 / 64 / 91 kt boundaries): disturbance, tropical depression/deep depression, cyclonic storm, severe cyclonic storm, very severe cyclonic storm, extremely severe/super cyclonic storm.
   - The auxiliary five-class head probabilities are reported for transparency labeled as an auxiliary class head. The primary category uses the regressed wind. **The class head often disagrees with the wind** (for example the bundled Invest 96E sample: wind 33.4 kt → depression, while the class head's largest probability is SCS at 24.8 %). The UI shows both and explains the disagreement.
   - Confidence shown is the provider's uncalibrated confidence field, derived from the Monte Carlo dropout spread; it is explicitly labeled **uncalibrated**. The spread is a precision indicator, not a calibrated probability or interval.
5. **Sample behaviour** (verified): Invest 96E real IR sample accepted, gate score 0.46, symmetry 0.46, cold concentration 0.491, wall contrast 0.485, eye contrast −0.037, raw wind 33.37 kt, MC mean 33.69 kt, std 0.77 kt, class head D_DD 17.9 %, CS 18.5 %, SCS 24.8 %, VSCS 19.3 %, ESCS 19.5 %. Talas sample rejected (symmetry 0.02, cold concentration 0.06). Colour-enhanced Himawari sample rejected as non-greyscale.

### Validation status
- The checkpoint loads and runs; gate outcomes on the original local samples match their documented intent.
- We did **not** reproduce an independent accuracy benchmark for Cloudie on a held-out satellite set. The upstream checkpoint metadata is stored in `backend/data/models/cloudie/metrics.json`; the demo does not claim operational accuracy.
- The model is a single-frame estimator; it does not localise a storm centre in geospatial coordinates and is not used as a detection model on arbitrary photos. Detection, localisation and structure are kept distinct: identification here is the gate's cyclone/no-cyclone screen plus wind grouping; localisation of the globe position comes from official/historical track data, not from Cloudie.

**License:** MIT (Cloudie code and weights). **Input domain:** single greyscale infrared frame centred on a tropical system.

## 2. Classification — observable characteristics

**Active provider:** `structure_cloudie_v1` (kind: derived from pretrained/gate features)

Seven independent dimensions, not one mutually exclusive label:

| Dimension | Values in this demo | Source | Explanation shown |
| --- | --- | --- | --- |
| Development stage | disturbance / depression / tropical storm / severe / very severe / extreme | Cloudie regressed wind grouping | Stage grouping based on regressed wind; not an official agency stage label |
| Structural organisation | organized / weak or unclear | Gate acceptance + mean gate score | Whether the frame passed the cold-core/organisation screen |
| Eye presence | eye signature supported / no clear eye signature | `eye_contrast` sign/threshold | Warm centre relative to cloud ring detected or not |
| Cloud symmetry | moderate / high / low | `symmetry` | Scale-relative radial symmetry score |
| Convective organisation | moderate / strong / weak | `cold_concentration` and `wall_contrast` | Cold-core concentration and eyewall contrast |
| Intensity category | knot grouping | Cloudie regressed wind | CYCLONE-X knot boundaries, not IMD warning classes |
| Trend | strengthening / weakening / stable / unavailable | Needs temporal evidence | Always `unavailable` for a single uploaded image; not inferred from one frame |

Each dimension carries a numeric value where meaningful, unit and an explanation. For historical replay, the observed classification is just the best-track wind grouping (a historical observation, not a model classification).

**Limitations:** the structure dimensions are descriptive features from the gate, not a trained multi-label classifier with reported per-dimension accuracy. `cyclonex_structure_v1` is registered as a planned internal provider.

## 3. Genesis prediction — 24 h formation probability

**Active provider:** `cyclonex_logistic_v0_1` (kind: internal trained baseline)

- **Question:** will best-track wind reach 34 kt (tropical-storm threshold) within 24 h?
- **Inputs:** current best-track wind, 6 h and 12 h wind change, position/basin context, disturbance state. **No satellite, SST, moisture or shear inputs.**
- **Model:** L2 logistic regression, trained by `backend/scripts/train_cyclonex_models.py` from IBTrACS rows (train seasons before 2025; test 2025+), split by storm/season to avoid leakage. Artifact: `backend/data/models/cyclonex_ridge.json`.
- **Held-out metrics (displayed in the UI):** n_train 3478, n_test 1854; positives 1156 train / 646 test; AUC 0.8352; Brier 0.1556; accuracy 0.7718 at threshold 0.5; precision 0.6778; recall 0.6579; confusion TP 425, FP 202, FN 221, TN 1006.
- **Availability rule:** only for points with at least 12 h of earlier track history and current wind below 34 kt. For an already-developed storm the provider returns “Not applicable: the observed wind is already at or above 34 kt”. For a single image it refuses because a track is required.
- **Uncertainty:** uncalibrated probability; the held-out Brier/AUC are shown. Not an official genesis forecast.
- **Verification:** at an analysis point, the realised outcome by +24 h is attached when later best-track data exists (for example Remal index 5: probability 35.9 %, actual wind 30 kt at +24 h → did not develop within the window).
- **License:** CYCLONE-X internal baseline trained on NOAA NCEI IBTrACS v04r01.

## 4. Track prediction — +24 h and +48 h positions

**Active provider:** `cyclonex_ridge_track_v0_1` (kind: internal trained baseline)

- **Inputs:** previous 12 h motion (zonal/meridional), latitude, longitude, day-of-year, current motion; no wind fields or NWP input. The provider is a statistical extrapolation baseline, **not** a numerical weather prediction model.
- **Model:** ridge regression per horizon predicting displacement in latitude/longitude, clipped to ±25°; trained and tested by the same script and split.
- **Held-out metrics:**
  - +24 h: mean position error 211.7 km vs persistence 222.5 km; median 174.6 km; n_train 9577, n_test 5381.
  - +48 h: mean position error 490.4 km vs persistence 542.1 km; median 402.1 km; n_train 8133, n_test 4462.
- **Uncertainty:** `uncertainty_radius_km` is the mean held-out position error at that horizon, explicitly not a calibrated 68 %/90 % cone. On the globe these are translucent amber circles.
- **Availability rule:** needs a prior best-track fix 6–18 h before the analysis point. Refused for single images.
- **Verification:** each horizon carries `actual` lat/lon and error in km when a best-track fix exists near the valid time. Example at Remal 25 May 12:00 UTC: +24 h predicted 20.82°, 88.18°; actual 21.20°, 89.10°; error 104.4 km. +48 h predicted 22.89°, 87.44°; actual 23.60°, 89.60°; error 234 km.
- **License:** internal baseline trained on IBTrACS v04r01.

## 5. Intensity prediction — +24 h and +48 h wind

There are two registered intensity providers, because this demo distinguishes still-image estimation from track-based future intensity:

1. **`cloudie_resnet18_nasa_v1`** — current still-image wind estimate described in section 1. Used in Observation analysis only.
2. **`cyclonex_ridge_intensity_v0_1`** — forecast of wind change at +24 h and +48 h from best-track history (active for historical/simulation replay). Kind: internal trained baseline.

Track-based details:
- **Inputs:** current wind, 12 h and 24 h wind trend, latitude, day-of-year. No SST, shear, ocean heat content or satellite sequence.
- **Held-out metrics:**
  - +24 h: MAE 11.04 kt vs persistence 12.48 kt; RMSE 15.41 kt; bias +0.42 kt; n_train 9577, n_test 5381.
  - +48 h: MAE 17.58 kt vs persistence 19.81 kt; n_train 8133, n_test 4462.
- **Outputs:** predicted wind in kt and km/h, delta, trend label (strengthening/weakening/stable), uncertainty ± kernel MAE (not a calibrated interval).
- **Pressure:** always `null` with the note “A validated pressure forecast model is not integrated.”
- **Availability rule:** needs at least 12 h of earlier wind history; refused for single images.
- **Verification:** `actual.wind_kt`, `actual.error_kt` attached when later best-track data exists. Example at Remal 25 May 12:00 UTC: +24 h predicted 41.4 kt vs actual 60 kt (+18.6 kt error); +48 h predicted 46.6 kt vs actual 35 kt (−11.6 kt). The card shows these errors rather than hiding them.

**License:** internal baseline trained on IBTrACS v04r01.

## Training script

`backend/scripts/train_cyclonex_models.py` is reproducible from the cached IBTrACS CSV. It writes all model parameters, feature names, means/stds and metrics into `backend/data/models/cyclonex_ridge.json`. Retraining replaces the artifact and updates the metrics displayed in the UI automatically. The split is by season/storm: train seasons before 2025, test 2025+; 2026 rows in the last-3-years file are sparse.

## What is deliberately not predicted

- No official-style forecast is generated when models are unsuitable. Single-frame uploads do not get genesis, track or intensity.
- No pressure prediction.
- No environmental scenario perturbation: no physically valid model is integrated to support it.
- No claim that the baselines understand SST, shear, moisture or cloud microphysics.
- No silent fallback to a generic weather model or a mock prediction.

## Replaceability path

| Task | Demo provider | Planned CYCLONE-X provider | Required work |
| --- | --- | --- | --- |
| Identification | `cloudie_gate_v1` | `cyclonex_ir_v1` | Train/evaluate detector on clean INSAT-3D/3DR IR chips; keep same identification contract |
| Classification | `structure_cloudie_v1` | `cyclonex_structure_v1` | Multi-label classifier with per-dimension validation; keep `dims` contract |
| Genesis | `cyclonex_logistic_v0_1` | Temporal model with environmental inputs | Add SST/shear/moisture features; validate by season; keep genesis contract |
| Track | `cyclonex_ridge_track_v0_1` | Temporal sequence / NWP-coupled model | Adapter that accepts forecast fields; same `horizons` shape incl. uncertainty |
| Intensity (forecast) | `cyclonex_ridge_intensity_v0_1` | Multi-frame IR + environmental model | Sequence input path; same `horizons` shape; pressure optional |

The frontend reads only stable task fields, so each replacement is a provider implementation + registry entry plus any explicitly declared adapter.
