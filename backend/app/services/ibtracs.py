"""Historical tropical-cyclone tracks from NOAA NCEI IBTrACS v04r01.

The file is the official "last3years" list. Best-track rows are historical
reanalysis, not live observations. The timeline ends at the last row in the
file; the data should not be described as a forecast.
"""
from __future__ import annotations

import csv
import math
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from pathlib import Path
from typing import Any

from ..categories import wind_to_category
from ..config import IBTRACS_CSV, IBTRACS_URL
from .net import UpstreamError, fetch_text

WIND_COLS = [
    "WMO_WIND", "USA_WIND", "NEWDELHI_WIND", "BOM_WIND", "TOKYO_WIND",
    "CMA_WIND", "REUNION_WIND", "HKO_WIND", "KMA_WIND", "NADI_WIND", "WELLINGTON_WIND",
]
PRES_COLS = [
    "WMO_PRES", "USA_PRES", "NEWDELHI_PRES", "BOM_PRES", "TOKYO_PRES",
    "CMA_PRES", "REUNION_PRES", "HKO_PRES", "KMA_PRES",
]
BASIN_NAMES = {
    "NA": "North Atlantic", "EP": "Eastern North Pacific", "WP": "Western North Pacific",
    "NI": "North Indian Ocean", "SI": "South Indian Ocean", "SP": "South Pacific",
    "SA": "South Atlantic",
}
SUBBASIN_NAMES = {"BB": "Bay of Bengal", "AS": "Arabian Sea", "CS": "Caribbean Sea", "GM": "Gulf of Mexico"}


def _float(v: Any) -> float | None:
    try:
        x = float(str(v).strip())
        return x if math.isfinite(x) else None
    except (TypeError, ValueError):
        return None


def _first(row: dict[str, str], cols: list[str]) -> float | None:
    for c in cols:
        v = _float(row.get(c))
        if v is not None:
            return v
    return None


_parsed = (None, None)
def _parse_file(path_str: str, mtime: float) -> dict[str, list[dict[str, Any]]]:
    tracks: dict[str, list[dict[str, Any]]] = defaultdict(list)
    with Path(path_str).open(newline="", encoding="utf-8", errors="ignore") as fh:
        header = next(fh).strip().split(",")
        next(fh)  # units row
        for raw in csv.DictReader(fh, fieldnames=header):
            if raw.get("TRACK_TYPE", "").strip() != "main":
                continue
            iso = raw.get("ISO_TIME", "").strip()
            lat, lon = _float(raw.get("LAT")), _float(raw.get("LON"))
            if not iso or lat is None or lon is None:
                continue
            try:
                when = datetime.fromisoformat(iso)
            except ValueError:
                continue
            row = {
                "time": when, "lat": lat, "lon": lon,
                "wind_field": next((k for k in WIND_COLS if _float(raw.get(k)) is not None),None),
                "r34_km": [round(n*1.852,1) if (n:=_float(raw.get("USA_R34_"+q))) is not None and n>=0 else None for q in ("NE","SE","SW","NW")],
                "eye_km": round(e*1.852,1) if (e:=_float(raw.get("USA_EYE"))) and e>0 else None,
                "wind_kt": _first(raw, WIND_COLS), "pressure_hpa": _first(raw, PRES_COLS),
                "season": int(raw["SEASON"]) if raw.get("SEASON", "").strip().isdigit() else None,
                "basin": (raw.get("BASIN") or "").strip() or "MM",
                "subbasin": (raw.get("SUBBASIN") or "").strip() or "MM",
                "name": (raw.get("NAME") or "").strip() or "UNNAMED",
                "nature": (raw.get("NATURE") or "").strip(),
                "agency": (raw.get("WMO_AGENCY") or "").strip(),
                "sid": raw.get("SID", ""),
            }
            tracks[raw["SID"]].append(row)
    parsed: dict[str, list[dict[str, Any]]] = {}
    for sid, rows in tracks.items():
        dedup: dict[datetime, dict[str, Any]] = {}
        for r in rows:
            dedup.setdefault(r["time"], r)
        rows = sorted(dedup.values(), key=lambda r: r["time"])
        if len(rows) >= 2:
            parsed[sid] = rows
    return parsed


import asyncio
import time
_lock = asyncio.Lock()
_retry = 0.0

def archive_info():
    stamp = IBTRACS_CSV.stat().st_mtime
    return {"archive_version":"v04r01", "archive_downloaded": datetime.fromtimestamp(stamp,timezone.utc).isoformat(),
            "stale":time.time()-stamp >= 86400}

async def ensure_cache():
    global _retry, _parsed
    async with _lock:
        exists = IBTRACS_CSV.exists() and IBTRACS_CSV.stat().st_size > 1_000_000
        if exists and (not archive_info()["stale"] or time.time() < _retry):
            return
        try:
            fetched = await fetch_text(IBTRACS_URL, ttl=86400, source="NOAA NCEI IBTrACS", attempts=2, max_bytes=40_000_000)
            if fetched.stale or len(fetched.data)<1_000_000 or not fetched.data.startswith("SID,SEASON,"):
                raise ValueError("Invalid or stale CSV")
            IBTRACS_CSV.parent.mkdir(parents=True, exist_ok=True)
            temp = IBTRACS_CSV.with_suffix(".part")
            await asyncio.to_thread(temp.write_text, fetched.data, encoding="utf-8")
            parsed = await asyncio.to_thread(_parse_file, str(temp), temp.stat().st_mtime)
            if not parsed:
                raise ValueError("No tracks")
            temp.replace(IBTRACS_CSV)
            _parsed = ((IBTRACS_CSV, IBTRACS_CSV.stat().st_mtime_ns), parsed)
            _retry = 0
        except Exception as exc:
            _retry = time.time()+300
            if not exists:
                raise UpstreamError("NOAA NCEI IBTrACS", str(exc)) from exc


async def load_tracks() -> dict[str, list[dict[str, Any]]]:
    global _parsed
    await ensure_cache()
    async with _lock:
        st = IBTRACS_CSV.stat()
        key = (IBTRACS_CSV, st.st_mtime_ns)
        if _parsed[0] != key:
            _parsed = (key, await asyncio.to_thread(_parse_file, str(IBTRACS_CSV), st.st_mtime))
        return _parsed[1]


def _iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _public_point(r: dict[str, Any]) -> dict[str, Any]:
    cat = wind_to_category(r["wind_kt"],r["basin"],r.get("wind_field"),r.get("agency"))
    return {
        "time": _iso(r["time"]), "lat": r["lat"], "lon": r["lon"],
        "wind_kt": r["wind_kt"], "wind_kmh": (round(r["wind_kt"] * 1.852, 1) if r["wind_kt"] is not None else None),
        "pressure_hpa": r["pressure_hpa"], "category": cat["code"], "category_label": cat["label"],
        "nature": r["nature"], "wind_source": r.get("wind_field"), "agency":r.get("agency"),"standard":cat.get("standard"), "period":cat.get("period"),
        "r34_km":r.get("r34_km"), "eye_km":r.get("eye_km"),
    }


async def list_storms(limit: int = 80) -> list[dict[str, Any]]:
    tracks = await load_tracks()
    out: list[dict[str, Any]] = []
    for sid, rows in tracks.items():
        name = rows[0]["name"]
        if not name or name.upper() in {"UNNAMED", "NOT_NAMED"}:
            continue
        winds = [r["wind_kt"] for r in rows if r["wind_kt"] is not None]
        pres = [r["pressure_hpa"] for r in rows if r["pressure_hpa"] is not None]
        if len(rows) < 3 or not winds:
            continue
        max_w = max(winds)
        if max_w < 34.0:
            continue
        out.append({
            "sid": sid, "name": name.title(), "season": rows[0]["season"], "basin": rows[0]["basin"],
            "basin_label": BASIN_NAMES.get(rows[0]["basin"], rows[0]["basin"]),
            "subbasin": rows[0]["subbasin"], "subbasin_label": SUBBASIN_NAMES.get(rows[0]["subbasin"]),
            "start": _iso(rows[0]["time"]), "end": _iso(rows[-1]["time"]),
            "max_wind_kt": round(max_w, 1), "min_pressure_hpa": min(pres) if pres else None,
            "peak_category": wind_to_category(max_w,rows[0]["basin"])["code"], "peak_category_label": wind_to_category(max_w,rows[0]["basin"])["label"],
            "points": len(rows), "is_indian_ocean": rows[0]["basin"] == "NI",
        })
    out.sort(key=lambda s: (s["is_indian_ocean"], s["season"] or 0, s["max_wind_kt"]), reverse=True)
    return out[:limit]


async def get_storm(sid: str) -> dict[str, Any] | None:
    tracks = await load_tracks()
    rows = tracks.get(sid)
    if not rows:
        return None
    points = [_public_point(r) for r in rows]
    winds = [r["wind_kt"] for r in rows if r["wind_kt"] is not None]
    pres = [r["pressure_hpa"] for r in rows if r["pressure_hpa"] is not None]
    peak_time = max((r for r in rows if r["wind_kt"] is not None), key=lambda r: r["wind_kt"])["time"]
    # Default analysis time: 24 h before peak intensity, where a +24 h and +48 h outcome usually exist.
    candidates = [i for i in range(len(rows)) if i > 0]
    default_idx = 0
    for i in candidates:
        if rows[i]["time"] >= peak_time - timedelta(hours=24):
            default_idx = i
            break
    # Prefer an index that has a row near +24 h in the future.
    for i in range(default_idx, -1, -1):
        tgt = rows[i]["time"] + timedelta(hours=24)
        if any(abs((r["time"] - tgt).total_seconds()) <= 3 * 3600 for r in rows[i + 1:]):
            default_idx = i
            break
    meta = {
        "sid": sid, "name": rows[0]["name"].title(), "season": rows[0]["season"],
        "basin": rows[0]["basin"], "basin_label": BASIN_NAMES.get(rows[0]["basin"], rows[0]["basin"]),
        "subbasin": rows[0]["subbasin"], "subbasin_label": SUBBASIN_NAMES.get(rows[0]["subbasin"]),
        "start": _iso(rows[0]["time"]), "end": _iso(rows[-1]["time"]),
        "max_wind_kt": max(winds) if winds else None, "min_pressure_hpa": min(pres) if pres else None,
        "peak_category": wind_to_category(max(winds) if winds else None,rows[0]["basin"]),
        "peak_time": _iso(peak_time) if winds else None, "points": len(rows),
        "is_indian_ocean": rows[0]["basin"] == "NI",
    }
    raw_index = list(range(len(rows)))
    return {
        "meta": meta, "track": points,
        "default_analysis_index": default_idx,
        "analysis_indices": [i for i in range(len(rows) - 1)],
        "raw": rows, "index": raw_index,
        "provenance": {
            "source": "NOAA NCEI IBTrACS v04r01 (last 3 years list)",
            "url": IBTRACS_URL,
            "kind": "historical_best_track",
            "note": "Historical reanalysis, not live data. IBTrACS merges official agency best tracks; WMO_WIND is used first, then USA_WIND and other agency columns.",
            **archive_info(),
        },
    }


def find_at(rows: list[dict[str, Any]], target: datetime, tol_hours: float = 3.0) -> tuple[int, dict[str, Any]] | None:
    best_i, best_dt = None, None
    for i, r in enumerate(rows):
        dt = abs((r["time"] - target).total_seconds())
        if best_dt is None or dt < best_dt:
            best_i, best_dt = i, dt
    if best_i is None or best_dt is None or best_dt > tol_hours * 3600:
        return None
    return best_i, rows[best_i]
