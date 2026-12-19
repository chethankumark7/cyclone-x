"""Train CYCLONE-X's own lightweight forecast models from IBTrACS v04r01.

These are transparent statistical baselines, not deep-learning models:
  * track: ridge regression on the previous 12 h motion
  * intensity: ridge regression on wind, recent wind trend and position
  * genesis: L2 logistic regression on disturbance wind and trend

The train/test split is by storm and season (train: seasons before 2025,
test: seasons 2025+). Metrics on the held-out storms are written into the
artifact and shown in the user interface.

Run:
  backend/.venv/bin/python backend/scripts/train_cyclonex_models.py
"""
from __future__ import annotations

import csv
import json
import math
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
CSV_PATH = ROOT / "data" / "cache" / "ibtracs_last3years.csv"
OUT_PATH = ROOT / "data" / "models" / "cyclonex_ridge.json"

WIND_COLS = [
    "WMO_WIND", "USA_WIND", "NEWDELHI_WIND", "BOM_WIND", "TOKYO_WIND",
    "CMA_WIND", "REUNION_WIND", "HKO_WIND", "KMA_WIND", "NADI_WIND",
    "WELLINGTON_WIND",
]
PRES_COLS = [
    "WMO_PRES", "USA_PRES", "NEWDELHI_PRES", "BOM_PRES", "TOKYO_PRES",
    "CMA_PRES", "REUNION_PRES", "HKO_PRES", "KMA_PRES",
]
BASINS = ["NA", "EP", "WP", "NI", "SI", "SP"]
TEST_FROM_SEASON = 2025
TIMES = ["00:00:00", "03:00:00", "06:00:00", "09:00:00", "12:00:00", "15:00:00", "18:00:00", "21:00:00"]


def _float(value):
    try:
        v = float(str(value).strip())
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def _first(row, cols):
    for col in cols:
        v = _float(row.get(col))
        if v is not None:
            return v
    return None


def load_tracks():
    with CSV_PATH.open(newline="", encoding="utf-8", errors="ignore") as fh:
        header = next(fh).strip().split(",")
        next(fh)  # units row
        tracks = defaultdict(list)
        for raw in csv.DictReader(fh, fieldnames=header):
            if raw.get("TRACK_TYPE", "").strip() != "main":
                continue
            iso = raw.get("ISO_TIME", "").strip()
            lat, lon = _float(raw.get("LAT")), _float(raw.get("LON"))
            if not iso or lat is None or lon is None:
                continue
            try:
                when = datetime.strptime(iso, "%Y-%m-%d %H:%M:%S")
            except ValueError:
                continue
            wind = _first(raw, WIND_COLS)
            pres = _first(raw, PRES_COLS)
            tracks[raw["SID"]].append({
                "time": when, "lat": lat, "lon": lon, "wind": wind, "pres": pres,
                "season": int(raw["SEASON"]), "basin": raw.get("BASIN", "").strip() or "MM",
                "name": (raw.get("NAME") or "").strip() or "UNNAMED",
                "nature": (raw.get("NATURE") or "").strip(),
            })
    out = {}
    for sid, rows in tracks.items():
        seen = {}
        for r in rows:
            seen.setdefault(r["time"], r)
        rows = sorted(seen.values(), key=lambda r: r["time"])
        if len(rows) >= 2:
            out[sid] = rows
    return out


def delta_lon(a, b):
    return ((a - b + 180.0) % 360.0) - 180.0


def nearest(rows, t, tol_h=2.6):
    return min(rows, key=lambda r: abs((r["time"] - t).total_seconds())) if rows else None


def at_offset(rows, t0, hours, tol_h=2.6):
    target = t0 + __import__("datetime").timedelta(hours=hours)
    r = nearest(rows, target)
    if r is None:
        return None
    if abs((r["time"] - target).total_seconds()) > tol_h * 3600:
        return None
    return r


class Ridge:
    def __init__(self, alpha=5.0):
        self.alpha = alpha

    def fit(self, X, y, cats=None):
        X = np.asarray(X, dtype=float)
        y = np.asarray(y, dtype=float)
        self.mean = X.mean(axis=0)
        self.std = X.std(axis=0)
        self.std[self.std < 1e-8] = 1.0
        Z = (X - self.mean) / self.std
        Z = np.column_stack([np.ones(len(Z)), Z])
        n, p = Z.shape
        # Larger penalty on slope terms, effectively tiny penalty on intercept.
        P = np.eye(p) * self.alpha
        P[0, 0] = 1e-6
        self.coef = np.linalg.solve(Z.T @ Z + P, Z.T @ y)
        return self

    def predict(self, X):
        X = np.atleast_2d(np.asarray(X, dtype=float))
        Z = (X - self.mean) / self.std
        return self.coef[0] + Z @ self.coef[1:]


def safe_auc(y_true, y_score):
    y_true = np.asarray(y_true); y_score = np.asarray(y_score)
    pos = y_true == 1; neg = y_true == 0
    if pos.sum() == 0 or neg.sum() == 0:
        return None
    order = np.argsort(y_score)
    ranks = np.empty(len(y_score), float)
    ranks[order] = np.arange(1, len(y_score) + 1)
    # average ties
    i = 0
    while i < len(y_score):
        j = i
        while j + 1 < len(y_score) and y_score[order[j + 1]] == y_score[order[i]]:
            j += 1
        if j > i:
            ranks[order[i:j + 1]] = (i + 1 + j + 1) / 2
        i = j + 1
    return float((ranks[pos].sum() - pos.sum() * (pos.sum() + 1) / 2) / (pos.sum() * neg.sum()))


def main():
    tracks = load_tracks()
    # ---------- track and intensity samples ----------
    track_samples = {24: [], 48: []}
    intensity_samples = {24: [], 48: []}
    soil_samples = []  # genesis rows (wind < 34 kt)

    for sid, rows in tracks.items():
        season = rows[0]["season"]
        basin = rows[0]["basin"]
        for i, r in enumerate(rows):
            w0 = r["wind"]
            if w0 is None:
                continue
            prev12 = at_offset(rows, r["time"], -12)
            prev24 = at_offset(rows, r["time"], -24)
            if prev12 is None:
                continue
            dt_h = (r["time"] - prev12["time"]).total_seconds() / 3600.0
            if not (6 <= dt_h <= 18):
                continue
            u24 = delta_lon(r["lon"], prev12["lon"]) * (24.0 / dt_h)  # deg lon / 24h
            v24 = (r["lat"] - prev12["lat"]) * (24.0 / dt_h)
            trend12 = None
            if prev12["wind"] is not None:
                trend12 = w0 - prev12["wind"]
            trend24 = None
            if prev24 is not None and prev24["wind"] is not None:
                trend24 = w0 - prev24["wind"]
            doy = r["time"].timetuple().tm_yday
            base_feats = [w0, trend12 if trend12 is not None else 0.0, trend24 if trend24 is not None else 0.0,
                          r["lat"], abs(r["lat"]), math.sin(math.radians(r["lat"])),
                          math.sin(2 * math.pi * doy / 365.25), math.cos(2 * math.pi * doy / 365.25)]
            for h in (24, 48):
                fut = at_offset(rows, r["time"], h)
                if fut is None or fut["wind"] is None:
                    continue
                dlon = delta_lon(fut["lon"], r["lon"])
                dlat = fut["lat"] - r["lat"]
                track_samples[h].append({
                    "sid": sid, "season": season, "y": [dlat, dlon],
                    "x": [u24, v24, r["lat"], math.sin(math.radians(r["lat"])),
                          math.cos(math.radians(r["lat"])), u24 * abs(r["lat"])],
                    "persistence": [v24 * h / 24.0, u24 * h / 24.0],
                })
                intensity_samples[h].append({
                    "sid": sid, "season": season, "y": fut["wind"] - w0,
                    "x": base_feats, "wind0": w0, "persistence": 0.0,
                })
            # genesis label: reaches 34 kt within next 24 h
            if w0 < 34.0:
                fut24 = at_offset(rows, r["time"], 24)
                fut12 = at_offset(rows, r["time"], 12)
                # keep rows where the track continues at least 12 h after t0
                if fut12 is None:
                    continue
                future_rows = [x for x in rows if r["time"] < x["time"] <= at_offset(rows, r["time"], 24)["time"]] if fut24 else []
                developed = 1 if (fut24 is not None and any((x["wind"] or 0) >= 34.0 for x in future_rows)) else 0
                # if no row reaches +24h, the label is negative only if the storm ends; keep it simple and skip
                if fut24 is None:
                    continue
                prev6 = at_offset(rows, r["time"], -6, tol_h=2.1)
                trend6 = (w0 - prev6["wind"]) if (prev6 is not None and prev6["wind"] is not None) else 0.0
                soil_samples.append({
                    "sid": sid, "season": season, "y": developed,
                    "x": [w0, trend6 if trend6 is not None else 0.0, trend12 or 0.0, r["lat"], abs(r["lat"]),
                          math.sin(math.radians(r["lon"])), math.cos(math.radians(r["lon"])),
                          math.sin(2 * math.pi * doy / 365.25), math.cos(2 * math.pi * doy / 365.25)]
                         + [1.0 if basin == b else 0.0 for b in BASINS]
                         + [1.0 if r["nature"] == "DS" else 0.0],
                })

    def split(samples):
        tr = [s for s in samples if s["season"] < TEST_FROM_SEASON]
        te = [s for s in samples if s["season"] >= TEST_FROM_SEASON]
        return tr, te

    artifact = {
        "version": "cyclonex-stat-v0.1",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "source": {
            "dataset": "IBTrACS v04r01 last3years (NOAA NCEI)",
            "url": "https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.last3years.list.v04r01.csv",
            "wind_column_order": WIND_COLS,
            "test_from_season": TEST_FROM_SEASON,
            "split": "by season; all rows from 2025+ are held out",
        },
        "track": {"horizons": {}}, "intensity": {"horizons": {}},
    }

    track_names = ["u24_deg_per_day", "v24_deg_per_day", "lat", "sin_lat", "cos_lat", "u24_x_abs_lat"]
    intensity_names = ["wind_kt", "trend_12h_kt", "trend_24h_kt", "lat", "abs_lat", "sin_lat", "sin_doy", "cos_doy"]

    print("=== TRACK ===")
    for h in (24, 48):
        tr, te = split(track_samples[h])
        Xtr = np.array([s["x"] for s in tr]); Ytr = np.array([s["y"] for s in tr])
        Xte = np.array([s["x"] for s in te]); Yte = np.array([s["y"] for s in te])
        model = Ridge(alpha=0.5).fit(Xtr, Ytr)
        pred = model.predict(Xte)
        pers = np.array([s["persistence"] for s in te])
        err_model = np.sqrt(((pred - Yte) ** 2).sum(axis=1))
        err_pers = np.sqrt(((pers - Yte) ** 2).sum(axis=1))
        metrics = {
            "n_train": len(tr), "n_test": len(te),
            "test_mean_position_error_km_model": float(err_model.mean() * 111.0),
            "test_mean_position_error_km_persistence": float(err_pers.mean() * 111.0),
            "test_median_position_error_km_model": float(np.median(err_model) * 111.0),
            "mae_lat_deg": float(np.abs(pred[:, 0] - Yte[:, 0]).mean()),
            "mae_lon_deg": float(np.abs(pred[:, 1] - Yte[:, 1]).mean()),
        }
        artifact["track"]["horizons"][str(h)] = {
            "feature_names": track_names, "mean": model.mean.tolist(), "std": model.std.tolist(),
            "coef": model.coef.tolist(), "clip_displacement_deg": [-25.0, 25.0] if h == 24 else [-40.0, 40.0],
            "metrics": metrics,
        }
        print(h, metrics)

    print("=== INTENSITY ===")
    for h in (24, 48):
        tr, te = split(intensity_samples[h])
        Xtr = np.array([s["x"] for s in tr]); Ytr = np.array([s["y"] for s in tr])
        Xte = np.array([s["x"] for s in te]); Yte = np.array([s["y"] for s in te])
        model = Ridge(alpha=5.0).fit(Xtr, Ytr)
        pred = model.predict(Xte)
        mae_m = float(np.abs(pred - Yte).mean())
        mae_p = float(np.abs(Yte).mean())
        metrics = {
            "n_train": len(tr), "n_test": len(te),
            "test_mae_kt_model": mae_m, "test_mae_kt_persistence": mae_p,
            "test_rmse_kt_model": float(np.sqrt(((pred - Yte) ** 2).mean())),
            "test_bias_kt_model": float((pred - Yte).mean()),
        }
        clip = 35.0 if h == 24 else 55.0
        artifact["intensity"]["horizons"][str(h)] = {
            "feature_names": intensity_names, "mean": model.mean.tolist(), "std": model.std.tolist(),
            "coef": model.coef.tolist(), "clip_delta_kt": [-clip, clip],
            "metrics": metrics,
        }
        print(h, metrics)

    print("=== GENESIS ===")
    tr, te = split(soil_samples)
    print("genesis samples train/test", len(tr), len(te), "pos train/test", sum(s["y"] for s in tr), sum(s["y"] for s in te))
    genesis_names = ["wind_kt", "trend_6h_kt", "trend_12h_kt", "lat", "abs_lat", "sin_lon", "cos_lon",
                     "sin_doy", "cos_doy"] + [f"basin_{b}" for b in BASINS] + ["nature_DS"]
    # drop rows with missing basin? basin one-hot all zero is allowed.
    Xtr = np.array([s["x"] for s in tr]); ytr = np.array([s["y"] for s in tr], float)
    Xte = np.array([s["x"] for s in te]); yte = np.array([s["y"] for s in te], float)
    mean = Xtr.mean(axis=0); std = Xtr.std(axis=0); std[std < 1e-8] = 1.0
    Ztr = np.column_stack([np.ones(len(Xtr)), (Xtr - mean) / std])
    w = np.zeros(Ztr.shape[1]); w[0] = math.log((ytr.mean() + 1e-4) / (1 - ytr.mean() + 1e-4))
    l2 = 1.0
    for it in range(3000):
        p = 1.0 / (1.0 + np.exp(-np.clip(Ztr @ w, -30, 30)))
        grad = Ztr.T @ (p - ytr) / len(ytr)
        grad[1:] += l2 * w[1:] / len(ytr)
        w -= 0.5 * grad
    prob_te = 1.0 / (1.0 + np.exp(-np.clip(np.column_stack([np.ones(len(Xte)), (Xte - mean) / std]) @ w, -30, 30)))
    auc = safe_auc(yte, prob_te)
    pred_label = (prob_te >= 0.5).astype(int)
    tp = int(((pred_label == 1) & (yte == 1)).sum()); fp = int(((pred_label == 1) & (yte == 0)).sum())
    fn = int(((pred_label == 0) & (yte == 1)).sum()); tn = int(((pred_label == 0) & (yte == 0)).sum())
    gmetrics = {
        "n_train": len(tr), "n_test": len(te),
        "positives_train": int(ytr.sum()), "positives_test": int(yte.sum()),
        "test_auc": auc,
        "test_brier": float(((prob_te - yte) ** 2).mean()),
        "test_accuracy_at_0_5": float((pred_label == yte).mean()),
        "test_precision_at_0_5": float(tp / (tp + fp)) if (tp + fp) else None,
        "test_recall_at_0_5": float(tp / (tp + fn)) if (tp + fn) else None,
        "confusion": {"tp": tp, "fp": fp, "fn": fn, "tn": tn},
    }
    enabled = bool(auc is not None and auc >= 0.70 and len(te) >= 200)
    print(gmetrics, "enabled", enabled)
    artifact["genesis"] = {
        "enabled": enabled, "window_hours": 24, "positive_wind_threshold_kt": 34.0,
        "feature_names": genesis_names, "mean": mean.tolist(), "std": std.tolist(),
        "coef": w.tolist(), "metrics": gmetrics,
        "limitations": "Best-track disturbance wind and recent trend only. No satellite, SST, shear or moisture inputs. "
                       "Trained on IBTrACS last3years; not an official genesis forecast.",
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(artifact, indent=2), encoding="utf-8")
    print("wrote", OUT_PATH, "size", OUT_PATH.stat().st_size)


if __name__ == "__main__":
    main()
