"""TRACK prediction provider: CYCLONE-X ridge-regression baseline.

Trained from IBTrACS rows (train seasons before 2025, test 2025+). It uses
the previous 12 h motion and position. Uncertainty is the mean held-out
position error, not a calibrated cone.
"""
from __future__ import annotations

import json
import math
from datetime import timedelta
from typing import Any

import numpy as np

from ..categories import compass
from ..config import STAT_MODEL_PATH
from .base import model_meta, now_iso, unavailable
from .features import at_offset, track_feature_dict

_CACHE: dict[str, Any] | None = None


def _artifact() -> dict[str, Any]:
    global _CACHE
    if _CACHE is None:
        _CACHE = json.loads(STAT_MODEL_PATH.read_text(encoding="utf-8"))
    return _CACHE


def _meta(a: dict[str, Any]) -> dict[str, Any]:
    t = a["track"]
    metrics = {h: v.get("metrics", {}) for h, v in t["horizons"].items()}
    return model_meta(
        provider="cyclonex_ridge_track_v0_1",
        model="CYCLONE-X track ridge baseline",
        version=a["version"], kind="internal_trained_baseline",
        license="CYCLONE-X internal baseline; trained on NOAA NCEI IBTrACS v04r01",
        source_url="https://www.ncei.noaa.gov/products/international-best-track-archive",
        calibrated=False,
        notes="Statistical baseline, not a numerical weather prediction model. Uses only previous 12 h motion and position. "
              "Uncertainty is the mean held-out position error in km, not a calibrated confidence cone.",
        metrics={**metrics, "test_years": "2025+"},
    )


def _haversine_km(lat1, lon1, lat2, lon2) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def _bearing(lat1, lon1, lat2, lon2) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(y, x)) + 360.0) % 360.0


def _prediction(rows: list[dict[str, Any]], index: int):
    a = _artifact()
    model = _meta(a)
    r = rows[index]
    feats = track_feature_dict(rows, index)
    if feats is None:
        return unavailable(model, "Track prediction needs at least 6–18 hours of earlier motion history for this point.", extra={"kind": "internal_model_prediction", "horizons": []})
    names = a["track"]["horizons"]["24"]["feature_names"]
    x = np.array([feats.get(n, 0.0) for n in names], dtype=float)
    horizons = []
    for h in ("24", "48"):
        hd = a["track"]["horizons"].get(h)
        if not hd:
            continue
        mean = np.array(hd["mean"], dtype=float); std = np.array(hd["std"], dtype=float); std[std < 1e-8] = 1.0
        coef = np.array(hd["coef"], dtype=float)
        z = (x - mean) / std
        pred = np.asarray(coef[0], dtype=float) + z @ np.asarray(coef[1:], dtype=float)
        pred = pred.reshape(2)
        lo, hi = hd.get("clip_displacement_deg", [-25.0, 25.0])
        dlat = float(np.clip(pred[0], lo, hi))
        dlon = float(np.clip(pred[1], lo, hi))
        fc_lat = round(max(-89.0, min(89.0, r["lat"] + dlat)), 2)
        fc_lon = ((r["lon"] + dlon + 180.0) % 360.0) - 180.0
        fc_lon = round(fc_lon, 2)
        m = hd.get("metrics", {})
        horizon = {
            "hours": int(h), "valid_at": (r["time"] + timedelta(hours=int(h))).isoformat() + "Z",
            "lat": fc_lat, "lon": fc_lon,
            "delta_lat": round(dlat, 2), "delta_lon": round(dlon, 2),
            "uncertainty_radius_km": round(float(m.get("test_mean_position_error_km_model", 0.0)), 1),
            "baseline_persistence_error_km": round(float(m.get("test_mean_position_error_km_persistence", 0.0)), 1),
            "uncertainty_note": "Mean held-out position error for this horizon. Not a calibrated 68% or 90% cone.",
        }
        # Actual best-track outcome is attached only for verification when data after the analysis time exists.
        actual = at_offset(rows, index, float(h))
        if actual is not None:
            horizon["actual"] = {
                "time": actual["time"].isoformat() + "Z", "lat": actual["lat"], "lon": actual["lon"],
                "error_km": round(_haversine_km(fc_lat, fc_lon, actual["lat"], actual["lon"]), 1),
                "note": "Best-track outcome after the analysis time, for verification.",
            }
        horizons.append(horizon)
    if not horizons:
        return unavailable(model, "Track model artifact has no horizons.", extra={"kind": "internal_model_prediction"})
    h24 = horizons[0]
    dt_h = 24.0
    dist = _haversine_km(r["lat"], r["lon"], h24["lat"], h24["lon"])
    brg = _bearing(r["lat"], r["lon"], h24["lat"], h24["lon"])
    return {
        "available": True, "kind": "internal_model_prediction",
        "current": {"lat": r["lat"], "lon": r["lon"], "valid_at": r["time"].isoformat() + "Z"},
        "horizons": horizons,
        "movement": {
            "direction_deg": round(brg, 0), "direction_text": compass(brg),
            "speed_kmh": round(dist / dt_h, 1), "speed_kt": round(dist / dt_h / 1.852, 1),
            "note": "Mean motion from the analysis point to the +24 h forecast position.",
        },
        "is_forecast": True, "model": model, "retrieved_at": now_iso(),
        "note": "CYCLONE-X statistical track baseline forecast. Clearly distinct from official advisories and from historical best track.",
    }


def predict_from_rows(rows: list[dict[str, Any]], index: int) -> dict[str, Any]:
    return _prediction(rows, index)


def predict_unavailable_observation() -> dict[str, Any]:
    a = _artifact()
    return unavailable(
        _meta(a),
        "Track prediction needs a current position and at least 6–18 hours of earlier motion history. A single infrared image does not provide a track.",
        extra={"kind": "internal_model_prediction", "horizons": []},
    )
