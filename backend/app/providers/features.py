"""Feature builders shared by the internal statistical models.

Feature names match the JSON artifact written by
scripts/train_cyclonex_models.py. Inputs are IBTrACS best-track rows.
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Any

BASINS = ["NA", "EP", "WP", "NI", "SI", "SP"]


def delta_lon(a: float, b: float) -> float:
    return ((a - b + 180.0) % 360.0) - 180.0


def at_offset(rows: list[dict[str, Any]], index: int, hours: float, tol_hours: float = 2.6) -> dict[str, Any] | None:
    t0: datetime = rows[index]["time"]
    target = t0 + timedelta(hours=hours)
    best, best_dt = None, None
    for j, r in enumerate(rows):
        if j == index:
            continue
        dt = abs((r["time"] - target).total_seconds())
        if best_dt is None or dt < best_dt:
            best, best_dt = j, dt
    if best is None or best_dt is None or best_dt > tol_hours * 3600:
        return None
    return rows[best]


def motion_uv24(rows: list[dict[str, Any]], index: int) -> tuple[float, float] | None:
    r = rows[index]
    prev = at_offset(rows, index, -12)
    if prev is None:
        return None
    dt_h = (r["time"] - prev["time"]).total_seconds() / 3600.0
    if not (6.0 <= dt_h <= 18.0):
        return None
    u24 = delta_lon(r["lon"], prev["lon"]) * (24.0 / dt_h)
    v24 = (r["lat"] - prev["lat"]) * (24.0 / dt_h)
    return u24, v24


def _doy_sin_cos(r: dict[str, Any]) -> tuple[float, float, float]:
    doy = r["time"].timetuple().tm_yday
    ang = 2 * math.pi * doy / 365.25
    return doy, math.sin(ang), math.cos(ang)


def track_feature_dict(rows: list[dict[str, Any]], index: int) -> dict[str, float] | None:
    r = rows[index]
    uv = motion_uv24(rows, index)
    if uv is None:
        return None
    u24, v24 = uv
    lat = r["lat"]
    return {
        "u24_deg_per_day": u24, "v24_deg_per_day": v24, "lat": lat,
        "sin_lat": math.sin(math.radians(lat)), "cos_lat": math.cos(math.radians(lat)),
        "u24_x_abs_lat": u24 * abs(lat),
    }


def intensity_feature_dict(rows: list[dict[str, Any]], index: int) -> dict[str, float] | None:
    r = rows[index]
    w0 = r.get("wind_kt")
    if w0 is None:
        return None
    prev12 = at_offset(rows, index, -12)
    if prev12 is None or prev12.get("wind_kt") is None:
        return None
    prev24 = at_offset(rows, index, -24)
    trend12 = w0 - prev12["wind_kt"]
    if prev24 is None or prev24.get("wind_kt") is None:
        return None
    trend24 = w0 - prev24["wind_kt"]
    lat = r["lat"]
    _, sin_doy, cos_doy = _doy_sin_cos(r)
    return {
        "wind_kt": float(w0), "trend_12h_kt": float(trend12), "trend_24h_kt": float(trend24),
        "lat": lat, "abs_lat": abs(lat), "sin_lat": math.sin(math.radians(lat)),
        "sin_doy": sin_doy, "cos_doy": cos_doy,
    }


def genesis_feature_dict(rows: list[dict[str, Any]], index: int) -> dict[str, float] | None:
    r = rows[index]
    w0 = r.get("wind_kt")
    if w0 is None:
        return None
    prev12 = at_offset(rows, index, -12)
    if prev12 is None or prev12.get("wind_kt") is None:
        return None
    prev6 = at_offset(rows, index, -6, tol_hours=2.1)
    trend12 = w0 - prev12["wind_kt"]
    if prev6 is None or prev6.get("wind_kt") is None:
        return None
    trend6 = w0 - prev6["wind_kt"]
    lat, lon = r["lat"], r["lon"]
    _, sin_doy, cos_doy = _doy_sin_cos(r)
    basin = rows[0].get("basin") or "MM"
    out = {
        "wind_kt": float(w0), "trend_6h_kt": float(trend6), "trend_12h_kt": float(trend12),
        "lat": lat, "abs_lat": abs(lat), "sin_lon": math.sin(math.radians(lon)),
        "cos_lon": math.cos(math.radians(lon)), "sin_doy": sin_doy, "cos_doy": cos_doy,
        "nature_DS": 1.0 if r.get("nature") == "DS" else 0.0,
    }
    for b in BASINS:
        out[f"basin_{b}"] = 1.0 if basin == b else 0.0
    return out
