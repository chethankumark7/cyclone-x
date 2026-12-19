"""INTENSITY prediction provider: CYCLONE-X ridge-regression baseline.

Forecasts wind change at +24 h and +48 h from current wind, recent wind
trend and position. Trained from IBTrACS rows (test: 2025+). Pressure is
not predicted because no validated wind-pressure model is integrated.
"""
from __future__ import annotations
from ..categories import wind_to_category

import json
from datetime import timedelta
from typing import Any

import numpy as np

from ..config import STAT_MODEL_PATH
from .base import model_meta, now_iso, unavailable
from .features import at_offset, intensity_feature_dict

_CACHE: dict[str, Any] | None = None


def _artifact() -> dict[str, Any]:
    global _CACHE
    if _CACHE is None:
        _CACHE = json.loads(STAT_MODEL_PATH.read_text(encoding="utf-8"))
    return _CACHE


def _meta(a: dict[str, Any]) -> dict[str, Any]:
    i = a["intensity"]
    metrics = {h: v.get("metrics", {}) for h, v in i["horizons"].items()}
    return model_meta(
        provider="cyclonex_ridge_intensity_v0_1",
        model="CYCLONE-X intensity ridge baseline",
        version=a["version"], kind="internal_trained_baseline",
        license="CYCLONE-X internal baseline; trained on NOAA NCEI IBTrACS v04r01",
        source_url="https://www.ncei.noaa.gov/products/international-best-track-archive",
        calibrated=False,
        notes="Statistical baseline for wind change only. Inputs: current wind, 12 h and 24 h wind trend, latitude, day-of-year. "
              "No sea-surface temperature, shear, ocean heat or satellite sequence is used. Not an official intensity forecast.",
        metrics={**metrics, "test_years": "2025+"},
    )


def _trend_label(delta: float) -> str:
    if delta >= 5.0:
        return "Strengthening"
    if delta <= -5.0:
        return "Weakening"
    return "Steady / little change"


def predict_from_rows(rows: list[dict[str, Any]], index: int) -> dict[str, Any]:
    a = _artifact()
    model = _meta(a)
    r = rows[index]
    w0 = r.get("wind_kt")
    if w0 is None:
        return unavailable(model, "Best-track wind is missing at the analysis time.", extra={"kind": "internal_model_prediction", "horizons": []})
    feats = intensity_feature_dict(rows, index)
    if feats is None:
        return unavailable(model, "Intensity prediction needs wind near both 12 and 24 hours before initialization.", extra={"kind": "internal_model_prediction", "horizons": []})
    names = a["intensity"]["horizons"]["24"]["feature_names"]
    x = np.array([feats.get(n, 0.0) for n in names], dtype=float)
    horizons = []
    for h in ("24", "48"):
        hd = a["intensity"]["horizons"].get(h)
        if not hd:
            continue
        mean = np.array(hd["mean"], dtype=float); std = np.array(hd["std"], dtype=float); std[std < 1e-8] = 1.0
        coef = np.array(hd["coef"], dtype=float)
        z = (x - mean) / std
        raw_delta = float(coef[0] + float(np.dot(z, coef[1:])))
        lo, hi = hd.get("clip_delta_kt", [-35.0, 35.0])
        delta = float(np.clip(raw_delta, lo, hi))
        wind_pred = round(max(10.0, min(200.0, float(w0) + delta)), 1)
        actual = at_offset(rows, index, int(h))
        m = hd.get("metrics", {})
        horizons.append({
            "hours": int(h), "valid_at": (r["time"] + timedelta(hours=int(h))).isoformat() + "Z",
            "category":wind_to_category(wind_pred,r.get("basin")), "wind_kt": wind_pred, "wind_kmh": round(wind_pred * 1.852, 1),
            "delta_kt": round(wind_pred - float(w0), 1),
            "trend": ("strengthening" if wind_pred - float(w0) >= 5 else ("weakening" if wind_pred - float(w0) <= -5 else "steady")),
            "trend_label": _trend_label(wind_pred - float(w0)),
            "pressure_hpa": None,
            "pressure_note": "A validated pressure forecast model is not integrated.",
            "uncertainty_kt": round(float(m.get("test_mae_kt_model", 0.0)), 2),
            "baseline_persistence_mae_kt": round(float(m.get("test_mae_kt_persistence", 0.0)), 2),
            "uncertainty_note": "Held-out mean absolute error in knots. Not a calibrated prediction interval.",
            "actual": ({
                "time": actual["time"].isoformat() + "Z", "wind_kt": actual.get("wind_kt"),
                "error_kt": (round(actual["wind_kt"] - wind_pred, 1) if actual.get("wind_kt") is not None else None),
                "note": "Best-track outcome after the analysis time, for verification.",
            } if actual is not None else {"available": False, "note": "No best-track observation exists near this horizon."}),
        })
    if not horizons:
        return unavailable(model, "Intensity model artifact has no horizons.", extra={"kind": "internal_model_prediction", "horizons": []})
    return {
        "available": True, "kind": "internal_model_prediction",
        "current_wind_kt": round(float(w0), 1), "current_wind_kmh": round(float(w0) * 1.852, 1),
        "horizons": horizons, "is_forecast": True, "model": model, "retrieved_at": now_iso(),
        "note": "CYCLONE-X statistical intensity baseline forecast. Clearly distinct from historical best-track wind and official forecasts.",
    }


def predict_unavailable_observation() -> dict[str, Any]:
    a = _artifact()
    return unavailable(
        _meta(a),
        "Intensity prediction needs current wind and 12–24 hours of earlier wind history. A single infrared image does not provide a track history.",
        extra={"kind": "internal_model_prediction", "horizons": []},
    )
