"""CLASSIFICATION provider: structure and development state.

The output has separate dimensions. They are not forced into one class.
Structure values come from the Cloudie gate's scale-relative features.
Eye presence is a brightness-contrast indicator, not a formal Dvorak eye
classification.
"""
from __future__ import annotations

from typing import Any

from ..categories import wind_to_category
from .base import model_meta, now_iso


def classification_meta() -> dict[str, Any]:
    return model_meta(
        provider="structure_cloudie_v1",
        model="Cloudie gate structure features + knot grouping",
        version="nasa-run-20261121",
        kind="derived_from_pretrained",
        license="MIT (Cloudie code and weights)",
        source_url="https://github.com/AnleaMJ/cloudie",
        calibrated=False,
        notes="Structure dimensions are derived from the Cloudie gate features. "
              "They describe the image; they do not establish official warning categories.",
    )


def _symmetry_label(v: float) -> str:
    return "Symmetric" if v >= 0.65 else ("Moderately symmetric" if v >= 0.45 else "Asymmetric")


def _organization_label(cold: float, wall: float) -> str:
    mean = (cold + wall) / 2.0
    return "Strong convective organization" if mean >= 0.65 else ("Moderate convective organization" if mean >= 0.45 else "Weak convective organization")


def _stage_from_wind(w: float) -> str:
    if w < 17:
        return "Disturbance / developing"
    if w < 34:
        return "Depression stage"
    if w < 64:
        return "Tropical storm to severe stage"
    if w < 91:
        return "Very severe stage"
    return "Extremely severe / mature stage"


def _trend_dimension(current_wind_kt: float | None, previous_wind_kt: float | None) -> dict[str, Any]:
    if current_wind_kt is None or previous_wind_kt is None:
        return {
            "code": "unavailable", "label": "Trend unavailable",
            "explanation": "Trend needs an earlier wind observation. CYCLONE-X does not infer strengthening or weakening from one image.",
            "value": None, "unit": "kt",
        }
    delta = float(current_wind_kt) - float(previous_wind_kt)
    code = "strengthening" if delta >= 5 else ("weakening" if delta <= -5 else "steady")
    return {
        "code": code, "label": code.capitalize(),
        "explanation": f"Change of {delta:+.1f} kt from the previous supported observation (threshold ±5 kt for this display).",
        "value": round(delta, 1), "unit": "kt", "previous_wind_kt": round(float(previous_wind_kt), 1),
    }


def classify(analysis: dict[str, Any], *, previous_wind_kt: float | None = None) -> dict[str, Any]:
    model = classification_meta()
    if not analysis.get("ok"):
        reason = analysis.get("reason") or analysis.get("message") or "No accepted observation."
        return {
            "available": False, "reason": reason, "dims": {}, "model": model, "retrieved_at": now_iso(),
            "note": "Structure classification is only produced for an accepted greyscale infrared frame.",
        }
    wind = float(analysis["wind_kt"])
    feats = (analysis.get("gate") or {}).get("features") or {}
    symmetry = float(feats.get("symmetry", 0.0))
    cold = float(feats.get("cold_concentration", 0.0))
    wall = float(feats.get("wall_contrast", 0.0))
    eye = float(feats.get("eye_contrast", 0.0))
    if eye >= 2.0:
        eye_dim = {"code": "eye_signature", "label": "Eye signature detected",
                   "value": round(eye, 2), "unit": "contrast ratio",
                   "explanation": "A warm centre relative to the surrounding cloud ring was detected. This is an image-contrast indicator, not a formal Dvorak eye classification."}
    elif eye >= 1.0:
        eye_dim = {"code": "weak_eye_signature", "label": "Weak eye signature",
                   "value": round(eye, 2), "unit": "contrast ratio",
                   "explanation": "Some centre-to-ring brightness contrast is present. It is not a clear eye."}
    else:
        eye_dim = {"code": "no_eye_signature", "label": "No clear eye signature",
                   "value": round(eye, 2), "unit": "contrast ratio",
                   "explanation": "No warm centre relative to the cloud ring was detected in this frame."}
    cat = wind_to_category(wind)
    dims = {
        "development_stage": {
            "code": analysis.get("category_code", cat["code"]), "label": _stage_from_wind(wind),
            "value": round(wind, 1), "unit": "kt",
            "explanation": "Stage grouping based on the Cloudie regressed wind. It is not an official agency stage label.",
        },
        "structural_organization": {
            "code": "organized", "label": "Organized tropical cloud system",
            "value": round((symmetry + cold + wall) / 3.0, 2), "unit": "mean gate score (0–1)",
            "explanation": "The gate accepted the frame: it has a cold core, radial organization and eyewall contrast above the configured thresholds.",
        },
        "eye_presence": eye_dim,
        "cloud_symmetry": {
            "code": "symmetric" if symmetry >= 0.65 else ("moderate" if symmetry >= 0.45 else "asymmetric"),
            "label": _symmetry_label(symmetry), "value": round(symmetry, 2), "unit": "0–1 symmetry score",
            "explanation": "Scale-relative radial symmetry of the cold cloud field around the storm centre.",
        },
        "convective_organization": {
            "code": "strong" if (cold + wall) / 2 >= 0.65 else ("moderate" if (cold + wall) / 2 >= 0.45 else "weak"),
            "label": _organization_label(cold, wall), "value": round(cold, 2), "unit": "cold-core concentration",
            "explanation": f"Cold-core concentration {cold:.2f}; eyewall-to-surroundings contrast {wall:.2f}.",
        },
        "intensity_category": {
            "code": cat["code"], "label": cat["label"], "value": round(wind, 1), "unit": "kt",
            "explanation": "CYCLONE-X knot-based grouping (17 / 34 / 48 / 64 / 91 kt). Not an official IMD warning class.",
        },
        "trend": _trend_dimension(wind, previous_wind_kt),
    }
    return {
        "available": True, "dims": dims, "wind_kt": round(wind, 1),
        "model": model, "retrieved_at": now_iso(),
        "summary": f"{dims['development_stage']['label']}; {_symmetry_label(symmetry).lower()}; {eye_dim['label'].lower()}.",
        "note": "Separate dimensions. They describe observable image structure and are not mutually exclusive agency categories.",
    }
