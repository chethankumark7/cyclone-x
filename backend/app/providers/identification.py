"""IDENTIFICATION provider: what is happening in the observation?

The Cloudie infrared gate answers "is this a plausible organized tropical
IR system?" and the Cloudie ResNet-18 wind estimate sets the intensity
class. This is identification + intensity grouping, not a formal Dvorak
classification and not a weather warning.
"""
from __future__ import annotations

from typing import Any

from .base import model_meta, now_iso

CATEGORY_ID = {
    "disturbance": ("tropical_disturbance", "Tropical disturbance"),
    "depression": ("tropical_depression", "Tropical depression / developing disturbance"),
    "tropical_storm": ("tropical_storm", "Tropical storm"),
    "severe": ("severe_tropical_cyclone", "Severe tropical cyclone"),
    "very_severe": ("severe_tropical_cyclone", "Severe tropical cyclone (very severe)"),
    "extreme": ("severe_tropical_cyclone", "Severe tropical cyclone (extremely severe / super)"),
}


def identification_meta() -> dict[str, Any]:
    return model_meta(
        provider="cloudie_gate_v1",
        model="cloudie IR gate + ResNet-18 intensity",
        version="nasa-run-20261121",
        kind="external_pretrained_plus_gate",
        license="MIT (Cloudie code and published weights)",
        source_url="https://github.com/AnleaMJ/cloudie",
        calibrated=False,
        notes="Identification combines the upstream infrared cyclone gate with CYCLONE-X knot-based class boundaries. "
              "The gate refuses colorized, flat, or non-organized frames. It is a research detector, not a warning service.",
        metrics={"gate": "radial symmetry, cold-core concentration, eyewall contrast, greyscale check"},
    )


def identify(analysis: dict[str, Any], *, previous_wind_kt: float | None = None) -> dict[str, Any]:
    model = identification_meta()
    if analysis.get("status") == "invalid_input":
        return {
            "available": False, "class_code": "unsupported_input", "class_label": "Unsupported observation",
            "confidence": None, "confidence_status": "not_applicable",
            "characteristics": ["The uploaded file is not a readable JPEG/PNG infrared frame."],
            "reason": analysis.get("reason"), "model": model, "retrieved_at": now_iso(),
            "kind": "observation_model_identification",
        }
    if analysis.get("status") == "gate_rejected":
        return {
            "available": False, "class_code": "unsupported_input",
            "class_label": "Inconclusive morphology screen",
            "confidence": None, "confidence_status": "not_applicable",
            "characteristics": [
                "The frame failed the infrared cyclone gate.",
                f"Gate reason: {analysis.get('reason', 'not supplied')}",
            ],
            "reason": analysis.get("reason"), "gate": analysis.get("gate"),
            "model": model, "retrieved_at": now_iso(),
            "kind": "observation_model_identification",
        }
    if not analysis.get("ok"):
        return {
            "available": False, "class_code": "unavailable", "class_label": "Identification unavailable",
            "confidence": None, "confidence_status": "not_applicable", "characteristics": [],
            "reason": analysis.get("reason") or analysis.get("message"), "model": model, "retrieved_at": now_iso(),
            "kind": "observation_model_identification",
        }
    code, label = CATEGORY_ID.get(analysis["category_code"], ("tropical_disturbance", "Tropical disturbance"))
    gate_feats = (analysis.get("gate") or {}).get("features") or {}
    chars = [
        f"Infrared cyclone gate score {analysis['gate']['score']:.2f} (accepted).",
        f"Radial symmetry {gate_feats.get('symmetry', 0):.2f}; cold-core concentration {gate_feats.get('cold_concentration', 0):.2f}.",
        f"ResNet-18 regressed maximum wind {analysis['wind_kt']:.1f} kt ({analysis['wind_kmh']:.0f} km/h).",
        f"Wind-based grouping: {analysis['category_label']}.",
    ]
    if previous_wind_kt is not None:
        delta = analysis["wind_kt"] - float(previous_wind_kt)
        chars.append(f"Change from previous wind {float(previous_wind_kt):.1f} kt: {delta:+.1f} kt.")
    return {
        "available": True, "class_code": "candidate", "class_label": "Candidate • experimental IR morphology screen", "center": None,
        "confidence": None, "confidence_status": "unsupported",
        "distribution": analysis.get("class_probs"),
        "characteristics": chars, "gate": analysis.get("gate"),
        "model": model, "retrieved_at": now_iso(),
        "kind": "observation_model_identification",
        "note": "Input passed symmetry, concentration and contrast checks. Cyclone presence and geographic centre are unverified.",
    }


def identify_best_track(point: dict[str, Any], *, is_observed: bool = True) -> dict[str, Any]:
    """Identification for a best-track point: observed category, not model inference."""
    wind = point.get("wind_kt")
    cat_label = point.get("category_label") or "Unknown"
    return {
        "available": True,
        "class_code": (point.get("category") or "unknown"),
        "class_label": cat_label,
        "confidence": None, "confidence_status": "not_applicable",
        "characteristics": [
            f"Best-track maximum wind {wind:.1f} kt." if wind is not None else "Best-track wind is missing at this time.",
            "This is an observed historical best-track category, not a model prediction.",
        ],
        "model": model_meta(
            provider="ibtracs", model="IBTrACS v04r01 best track", version="v04r01",
            kind="historical_observation", license="NOAA NCEI open data (citation required)",
            source_url="https://www.ncei.noaa.gov/products/international-best-track-archive",
            notes="Historical best-track classification; no model inference.",
        ),
        "retrieved_at": now_iso(), "kind": "historical_best_track_observation",
    }
