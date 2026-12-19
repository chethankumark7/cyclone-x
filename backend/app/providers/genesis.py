"""GENESIS prediction provider: will this disturbance develop?

Active provider: CYCLONE-X L2 logistic regression trained from IBTrACS
disturbance wind, recent wind trend, position, day-of-year and basin.
Forecast window: 24 hours. Positive label: best-track wind reaches 34 kt.
Only available when a track with history is supplied.
"""
from __future__ import annotations

import json
import math
from typing import Any

import numpy as np

from ..config import STAT_MODEL_PATH
from .base import model_meta, now_iso, unavailable
from .features import at_offset, genesis_feature_dict

_CACHE: dict[str, Any] | None = None


def _artifact() -> dict[str, Any]:
    global _CACHE
    if _CACHE is None:
        _CACHE = json.loads(STAT_MODEL_PATH.read_text(encoding="utf-8"))
    return _CACHE


def _meta(a: dict[str, Any]) -> dict[str, Any]:
    g = a["genesis"]
    return model_meta(
        provider="cyclonex_logistic_v0_1",
        model="CYCLONE-X genesis logistic baseline",
        version=a["version"], kind="internal_trained_baseline",
        license="CYCLONE-X internal baseline; trained on NOAA NCEI IBTrACS v04r01",
        source_url="https://www.ncei.noaa.gov/products/international-best-track-archive",
        calibrated=False,
        notes=g.get("limitations"),
        metrics={**g.get("metrics", {}), "window_hours": g.get("window_hours"),
                 "positive_threshold_kt": g.get("positive_wind_threshold_kt"),
                 "test_years": "2025+"},
    )


def _not_applicable(reason: str, model: dict[str, Any] | None = None) -> dict[str, Any]:
    a = _artifact()
    return unavailable(model or _meta(a), reason, extra={
        "horizon_hours": 24, "probability": None, "probability_percent": None,
        "kind": "internal_model_prediction",
    })


def predict_from_rows(rows: list[dict[str, Any]], index: int) -> dict[str, Any]:
    a = _artifact()
    model = _meta(a)
    g = a.get("genesis") or {}
    if not g.get("enabled"):
        return _not_applicable("No validated genesis model is registered.", model)
    r = rows[index]
    w0 = r.get("wind_kt")
    if w0 is None:
        return _not_applicable("Best-track wind is missing at the analysis time.", model)
    if float(w0) >= 34.0:
        return _not_applicable(
            "Not applicable: the observed wind is already at or above 34 kt, so the system is no longer a pre-genesis disturbance.",
            model,
        )
    feats = genesis_feature_dict(rows, index)
    if feats is None:
        return _not_applicable("Genesis requires wind readings near 6 and 12 hours before initialization.", model)
    names = g["feature_names"]
    x = np.array([feats.get(n, 0.0) for n in names], dtype=float)
    mean = np.array(g["mean"], dtype=float)
    std = np.array(g["std"], dtype=float)
    std[std < 1e-8] = 1.0
    coef = np.array(g["coef"], dtype=float)
    z = (x - mean) / std
    logit = float(coef[0] + float(np.dot(z, coef[1:])))
    prob = 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, logit))))
    prob = max(0.001, min(0.999, prob))
    evidences = [
        f"Current best-track wind: {float(w0):.0f} kt.",
        f"Wind change over the previous 6 h: {feats['trend_6h_kt']:+.1f} kt; over 12 h: {feats['trend_12h_kt']:+.1f} kt.",
        f"Position: {r['lat']:.1f}°, {r['lon']:.1f}°; basin: {rows[0].get('basin', 'unknown')}.",
        "No satellite, sea-surface temperature, moisture or shear inputs are used by this baseline.",
    ]
    return {
        "available": True, "kind": "internal_model_prediction",
        "probability": round(prob, 4), "probability_percent": round(prob * 100.0, 1),
        "horizon_hours": int(g.get("window_hours", 24)),
        "event": "Best-track wind reaches 34 kt (tropical-storm threshold) within the forecast window.",
        "threshold_kt": float(g.get("positive_wind_threshold_kt", 34.0)),
        "validation_at_analysis_time": _validation(rows, index, threshold=34.0, hours=24),
        "evidence": evidences,
        "uncertainty": {
            "status": "uncalibrated_probability",
            "note": f"Held-out Brier score {g['metrics'].get('test_brier', 0):.3f} and AUC {g['metrics'].get('test_auc', 0):.3f}. "
                    "This is a statistical baseline probability, not an official genesis forecast.",
        },
        "is_forecast": True, "model": model, "retrieved_at": now_iso(),
    }


def _validation(rows: list[dict[str, Any]], index: int, *, threshold: float, hours: int) -> dict[str, Any]:
    """Show what actually happened at the horizon, when best-track data covers it."""
    fut = at_offset(rows, index, hours)
    if fut is None:
        return {"available": False, "reason": "No best-track observation exists near the end of this forecast window."}
    window = [x for x in rows[index+1:] if x["time"] <= fut["time"]]
    reached = any(x.get("wind_kt") is not None and x["wind_kt"] >= threshold for x in window)
    if not reached and any(x.get("wind_kt") is None for x in window):
        return {"available": False, "reason": "Incomplete wind record."}
    return {
        "available": True, "actual_time": fut["time"].isoformat() + "Z",
        "actual_wind_kt": fut.get("wind_kt"),
        "developed": bool(reached),
        "note": "Window outcome from the historical best track, shown only when data after the analysis time exists.",
    }


def predict_unavailable_observation() -> dict[str, Any]:
    a = _artifact()
    return _not_applicable(
        "Genesis prediction needs a disturbance track with at least 12 h of earlier history. A single infrared image is not enough for the validated genesis model.",
        _meta(a),
    )
