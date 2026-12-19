"""Model provider registry and application-level orchestration.

The frontend calls tasks (identify, classify, genesis, track, intensity),
never a model directly. Swapping a model means registering a provider that
implements the same output contract and changing the registry entry.
"""
from __future__ import annotations

from typing import Any

from ..config import MODEL_DISCLAIMER, PROVIDER_REGISTRY
from . import classification, genesis, identification, intensity_pred, track
from .base import now_iso
from .cloudie_intensity import get_cloudie


def registry_snapshot() -> dict[str, Any]:
    service = get_cloudie()
    return {
        "tasks": PROVIDER_REGISTRY,
        "model_loaded": service.available,
        "model_load_error": service._load_error,  # noqa: SLF001 - diagnostic only
        "provider_contract": {
            "identification": ["available", "class_code", "class_label", "confidence", "confidence_status", "characteristics", "model"],
            "classification": ["available", "dims", "model"],
            "genesis": ["available", "probability", "probability_percent", "horizon_hours", "uncertainty", "evidence", "model"],
            "track": ["available", "current", "horizons", "movement", "model"],
            "intensity": ["available", "current_wind_kt", "horizons", "model"],
            "common_model_meta": ["provider", "model", "version", "kind", "license", "source_url", "calibrated", "notes", "metrics", "disclaimer"],
        },
        "disclaimer": MODEL_DISCLAIMER,
        "retrieved_at": now_iso(),
    }


def analyze_observation(image_bytes: bytes, *, filename: str | None = None) -> dict[str, Any]:
    service = get_cloudie()
    analysis = service.analyze(image_bytes)
    identification_out = identification.identify(analysis)
    classification_out = classification.classify(analysis)
    obs = {
        "filename": filename,
        "ok": bool(analysis.get("ok")),
        "status": analysis.get("status"),
        "reason": analysis.get("reason"),
        "message": analysis.get("message"),
        "wind_kt": analysis.get("wind_kt"),
        "wind_kmh": analysis.get("wind_kmh"),
        "category_code": analysis.get("category_code"),
        "category_label": analysis.get("category_label"),
        "class_probs": analysis.get("class_probs"),
        "class_argmax": analysis.get("class_argmax"),
        "class_head_note": analysis.get("class_head_note"),
        "dropout_std_kt": analysis.get("dropout_std_kt"),
        "confidence": analysis.get("confidence"),
        "confidence_status": analysis.get("confidence_status"),
        "gate": analysis.get("gate"),
        "preprocessing": analysis.get("preprocessing"),
        "input": analysis.get("input"),
        "model": analysis.get("model"),
        "retrieved_at": analysis.get("retrieved_at"),
    }
    return {
        "data_kind": "experimental_model_analysis",
        "observation": obs,
        "identification": identification_out,
        "classification": classification_out,
        "predictions": {
            "genesis": genesis.predict_unavailable_observation(),
            "track": track.predict_unavailable_observation(),
            "intensity": intensity_pred.predict_unavailable_observation(),
        },
        "provenance": {
            "kind": "experimental_model_analysis",
            "input": "User-supplied greyscale infrared image. Model output is an experimental estimate, not an official observation.",
            "model_checkpoint": "Cloudie NASA ResNet-18 run 2026-11-21 (HF: Anlea/cloudie-weights)",
            "retrieved_at": now_iso(),
        },
        "disclaimer": MODEL_DISCLAIMER,
    }


def analyze_track_point(rows: list[dict[str, Any]], index: int) -> dict[str, Any]:
    r = rows[index]
    # Best-track point and its public representation.
    from ..categories import wind_to_category
    from ..services.ibtracs import _public_point  # local helper shared with the historical service

    point = _public_point(r)
    point["index"] = index
    cat = wind_to_category(r.get("wind_kt"),r["basin"],r.get("wind_field"),r.get("agency"))
    observed_identification = identification.identify_best_track(point)
    observed_classification = {
        "available": True,
        "dims": {
            "intensity_category": {
                "code": cat["code"], "label": cat["label"], "value": r.get("wind_kt"), "unit": "kt",
                "explanation": "Observed historical best-track wind grouping. Not a model output.",
            },
        },
        "summary": f"Observed best-track category: {cat['label']}.",
        "model": {
            "provider": "ibtracs", "model": "IBTrACS v04r01 best track", "version": "v04r01",
            "kind": "historical_observation", "license": "NOAA NCEI open data",
            "source_url": "https://www.ncei.noaa.gov/products/international-best-track-archive",
            "calibrated": False, "notes": "Observed historical best track.", "metrics": {},
            "disclaimer": MODEL_DISCLAIMER,
        },
        "note": "Historical observation, not a model classification.",
    }
    return {
        "data_kind": "historical_replay",
        "analysis_point": point,
        "observed": {"identification": observed_identification, "classification": observed_classification},
        "predictions": {
            "genesis": genesis.predict_from_rows(rows, index),
            "track": track.predict_from_rows(rows, index),
            "intensity": intensity_pred.predict_from_rows(rows, index),
        },
        "provenance": {
            "kind": "historical_replay_with_experimental_model_predictions",
            "note": "The analysis point and its classification are historical best-track observations. The track, intensity and genesis outputs are CYCLONE-X model predictions made from information available up to the analysis point. Later best-track points are used only to show what actually happened.",
            "retrieved_at": now_iso(),
        },
        "disclaimer": MODEL_DISCLAIMER,
    }


def advisory_track(observed):
    """Apply the motion-only provider to time-resolved fixes. Never use forecast points as inputs."""
    from datetime import datetime,timezone
    rows=[]
    for fix in observed:
        if not fix.get("time") or fix.get("kind")!="observed":
            continue
        try:
            stamp=datetime.fromisoformat(fix["time"]).astimezone(timezone.utc).replace(tzinfo=None)
            if abs(fix["lat"])<=90 and abs(fix["lon"])<=180:
                rows.append(dict(time=stamp,lat=fix["lat"],lon=fix["lon"]))
        except (KeyError,TypeError,ValueError):
            continue
    rows.sort(key=lambda r:r["time"])
    if len(rows)<2:
        return {"available":False,"reason":"No time-resolved GDACS observation history."}
    return track.predict_from_rows(rows,len(rows)-1)
