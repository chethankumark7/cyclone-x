"""Shared wind categories and compass helpers.

The knot thresholds follow the grouping used by the Cloudie checkpoint
(17 / 34 / 48 / 64 / 91 kt). They are aligned with the IMD scale for
readability, but they are CYCLONE-X's grouping, not an official warning.
"""
from __future__ import annotations

from typing import Any

THRESHOLDS = [17.0, 34.0, 48.0, 64.0, 91.0]
CLOUDIE_CLASSES = ["D_DD", "CS", "SCS", "VSCS", "ESCS_SUCS"]
CLOUDIE_LABELS = {
    "D_DD": "Depression / deep depression",
    "CS": "Cyclonic storm",
    "SCS": "Severe cyclonic storm",
    "VSCS": "Very severe cyclonic storm",
    "ESCS_SUCS": "Extremely severe / super cyclonic storm",
}

CATEGORIES = [
    {"code": "disturbance", "label": "Tropical disturbance", "min_kt": 0, "max_kt": 17},
    {"code": "depression", "label": "Tropical depression / deep depression", "min_kt": 17, "max_kt": 34},
    {"code": "tropical_storm", "label": "Cyclonic storm (tropical storm)", "min_kt": 34, "max_kt": 48},
    {"code": "severe", "label": "Severe cyclonic storm", "min_kt": 48, "max_kt": 64},
    {"code": "very_severe", "label": "Very severe cyclonic storm", "min_kt": 64, "max_kt": 91},
    {"code": "extreme", "label": "Extremely severe / super cyclonic storm", "min_kt": 91, "max_kt": 999},
]

COMPASS_16 = [
    "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
    "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
]


def wind_to_category(wind_kt, basin=None, field=None, agency=None):
    agency = str(agency).lower() if field == "WMO_WIND" else ""
    period = ("10 min" if field=="TOKYO_WIND" or agency=="tokyo" else "3 min" if field=="NEWDELHI_WIND" or agency=="newdelhi" else
              "1 min" if field=="USA_WIND" or agency in ("hurdat_atl","hurdat_epa","atcf","usa") else "unknown")
    if wind_kt is None or not 0 <= wind_kt < 999:
        return dict(code="unknown",label="Unavailable",standard="Unavailable",period=period,min_kt=None,max_kt=None)
    if basin=="NI":
        scale = "IMD wind thresholds (3 min)"
        limits = [0,17,28,34,48,64,90,120]
        names = ["Below depression","Depression","Deep depression","Cyclonic storm","Severe cyclonic storm","Very severe cyclonic storm","Extremely severe cyclonic storm","Super cyclonic storm"]
        codes = ["disturbance","depression","deep_depression","tropical_storm","severe","very_severe","extreme","super"]
        compatible = period=="3 min"
    elif basin=="WP":
        scale = "JMA thresholds (10 min)"
        limits = [0,34,48,64,85,105]
        names = ["Tropical depression","Tropical storm","Severe tropical storm","Typhoon","Very strong typhoon","Violent typhoon"]
        codes = ["depression","tropical_storm","severe","very_severe","extreme","super"]
        compatible = period=="10 min"
    elif basin in ("NA","EP"):
        scale = "NHC / Saffir-Simpson hurricane thresholds (1 min)"
        limits = [0,34,64,83,96,113,137]
        names = ["Below tropical storm","Tropical storm"]+[f"Category {i} hurricane" for i in range(1,6)]
        codes = ["depression","tropical_storm","severe","very_severe","extreme","extreme","extreme"]
        compatible = period=="1 min"
    else:
        band = next(c for c in CATEGORIES if c["min_kt"] <= wind_kt < c["max_kt"])
        return {**band,"label": f'{band["min_kt"]} to <{band["max_kt"]} kt' if wind_kt<91 else "91 kt or higher",
                "standard":"CYCLONE-X wind band only", "period":period}
    i = max(j for j,t in enumerate(limits) if wind_kt>=t)
    return dict(code=codes[i],label=names[i]+("" if compatible else " (threshold comparison only)"),
                standard=scale,period=period,min_kt=limits[i],max_kt=(limits+[None])[i+1])


def compass(deg: float | None) -> str | None:
    if deg is None:
        return None
    idx = int((float(deg) % 360 + 11.25) // 22.5) % 16
    return COMPASS_16[idx]


def kmh_to_kt(v: float | None) -> float | None:
    return None if v is None else float(v) / 1.852


def kt_to_kmh(v: float | None) -> float | None:
    return None if v is None else float(v) * 1.852
