"""Live tropical-cyclone observations and official forecast tracks from GDACS.

GDACS is run by the UN/EC JRC and aggregates RSMC/JTWC tropical-cyclone
advisories. The list endpoint covers the last few days; geometry for one
event contains the observed track points, forecast points and uncertainty
cones. GDACS does not expose central pressure here, so pressure is reported
as unavailable rather than estimated.
"""
from __future__ import annotations

import math
import statistics
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote

from ..categories import compass, kmh_to_kt, kt_to_kmh, wind_to_category
from ..config import GDACS_BASE
from .net import UpstreamError, fetch_json

LIST_URL = f"{GDACS_BASE}/events/geteventlist/EVENTS4APP"


def _parse_time(s: str | None) -> datetime | None:
    if not s:
        return None
    s = s.strip().replace("Z", "")
    try:
        return datetime.fromisoformat(s).replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat(timespec="seconds").replace("+00:00", "Z") if dt else None


async def list_active() -> dict[str, Any]:
    fetched = await fetch_json(LIST_URL, ttl=180, source="GDACS (UN/EC JRC)", attempts=2)
    if not isinstance(fetched.data,dict) or not isinstance(fetched.data.get("features"),list):
        raise UpstreamError("GDACS","Invalid response. Active storm count unavailable.")
    features = fetched.data["features"]
    systems = []
    for f in features:
        p = f.get("properties") or {}
        if p.get("eventtype") != "TC":
            continue
        geom = f.get("geometry") or {}
        coords = geom.get("coordinates") or [None, None]
        if geom.get("type") == "Point" and len(coords) >= 2:
            try:
                lon, lat = float(coords[0]), float(coords[1])
                if not (-90<=lat<=90 and -180<=lon<=180):
                    lat,lon=None,None
            except (ValueError,TypeError):
                lat,lon=None,None
        else:
            lat, lon = None, None
        sev = p.get("severitydata") or {}
        wind_kmh = sev.get("severity")
        try:
            wind_kmh = float(wind_kmh) if wind_kmh is not None else None
        except (TypeError, ValueError):
            wind_kmh = None
        wind_kt = kmh_to_kt(wind_kmh)
        systems.append({
            "id": str(p.get("eventid")), "episode_id": p.get("episodeid"),
            "eventname": p.get("eventname") or p.get("name") or "Unnamed system",
            "name": p.get("name") or p.get("eventname") or "Tropical cyclone",
            "source": p.get("source"), "alert_level": p.get("alertlevel"),
            "lat": lat, "lon": lon,
            "max_wind_kmh": round(wind_kmh, 1) if wind_kmh is not None else None,
            "max_wind_kt": round(wind_kt, 1) if wind_kt is not None else None,
            "severity_text": sev.get("severitytext"),
            "category": wind_to_category(wind_kt),
            "updated_at": _iso(_parse_time(p.get("datemodified"))),
            "from": _iso(_parse_time(p.get("fromdate"))), "to": _iso(_parse_time(p.get("todate"))),
            "report_url": (p.get("url") or {}).get("report"),
            "geometry_url": (p.get("url") or {}).get("geometry"),
            "countries": [c.get("countryname") for c in (p.get("affectedcountries") or []) if c.get("countryname")],
        })
    return {
        "systems": systems,
        "retrieved_at": fetched.fetched_at, "stale": fetched.stale,
        "provenance": {
            "source": "GDACS (Global Disaster Alert and Coordination System, UN/EC JRC)",
            "url": LIST_URL, "kind": "official_observations_and_forecasts",
            "coverage": "Active tropical cyclones reported worldwide in the last few days.",
            "note": "Coordinates, wind and tracks are official agency advisories aggregated by GDACS. CYCLONE-X does not modify them.",
        },
    }


def _centroid(ring: list[list[float]]) -> tuple[float, float] | None:
    pts = [p for p in ring if isinstance(p, (list, tuple)) and len(p) >= 2]
    if not pts:
        return None
    lon = statistics.fmean(float(p[0]) for p in pts[:-1] if len(pts) > 1) if len(pts) > 1 else float(pts[0][0])
    lat = statistics.fmean(float(p[1]) for p in pts[:-1] if len(pts) > 1) if len(pts) > 1 else float(pts[0][1])
    return lat, lon


def _label_time(label: str, anchor: datetime, start: datetime | None, end: datetime | None) -> datetime | None:
    # GDACS labels are DD/MM HH:MM UTC, e.g. "16/12 00:00 UTC".
    parts = label.replace("UTC", "").strip().split()
    if len(parts) < 2 or "/" not in parts[0] or ":" not in parts[1]:
        return None
    try:
        day_s, month_s = parts[0].split("/")
        hour_s, minute_s = parts[1].split(":")
        day, month, hour, minute = int(day_s), int(month_s), int(hour_s), int(minute_s)
    except ValueError:
        return None
    mid = anchor
    if start and end:
        mid = start + (end - start) / 2
    best = None
    for year in (mid.year - 1, mid.year, mid.year + 1):
        try:
            cand = datetime(year, month, day, hour, minute, tzinfo=timezone.utc)
        except ValueError:
            continue
        dist = abs((cand - mid).total_seconds())
        if best is None or dist < best[0]:
            best = (dist, cand)
    return best[1] if best else None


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


def _parse_geometry(geo: dict[str, Any], props: dict[str, Any]) -> dict[str, Any]:
    features = geo.get("features", []) if isinstance(geo, dict) else []
    episode = int(props.get("episodeid") or 0)
    modified = _parse_time(props.get("datemodified")) or datetime.now(timezone.utc)
    start = _parse_time(props.get("fromdate"))
    end = _parse_time(props.get("todate"))
    current_lat = current_lon = None
    points: list[dict[str, Any]] = []
    cones: list[dict[str, Any]] = []
    for f in features:
        p = f.get("properties") or {}
        g = f.get("geometry") or {}
        cls = str(p.get("Class") or "")
        gtype = g.get("type")
        if cls == "Point_Centroid" and gtype == "Point":
            coords = g.get("coordinates") or []
            if len(coords) >= 2:
                current_lon, current_lat = float(coords[0]), float(coords[1])
        elif cls.startswith("Point_Polygon_Point_") and gtype == "Polygon":
            suffix = cls.rsplit("_", 1)[-1]
            if not suffix.isdigit():
                continue
            idx = int(suffix)
            rings = g.get("coordinates") or []
            if not rings:
                continue
            c = _centroid(rings[0])
            if c is None:
                continue
            lat, lon = c
            when = _label_time(str(p.get("polygonlabel") or ""), modified, start, end)
            points.append({
                "index": idx, "lat": round(lat, 3), "lon": round(lon, 3),
                "time": _iso(when), "label": p.get("polygonlabel"),
                "kind": "observed" if idx <= episode else "forecast",
                "source": "GDACS track point (official advisory)",
            })
        elif "Cone" in str(p.get("polygonlabel") or "") or "Cone" in cls:
            if gtype == "Polygon":
                cones.append({"type": "Polygon", "coordinates": g.get("coordinates")})
            elif gtype == "MultiPolygon":
                cones.append({"type": "MultiPolygon", "coordinates": g.get("coordinates")})
    points.sort(key=lambda x: x["index"])
    # GDACS episode IDs can be offset from the point index by one. Find the
    # track point nearest the current centroid and use it as the observed /
    # forecast boundary. Fall back to the episode index only if no centroid.
    cutoff = episode
    nearest_idx, nearest_km = None, None
    if current_lat is not None and current_lon is not None:
        for p in points:
            d = _haversine_km(current_lat, current_lon, p["lat"], p["lon"])
            if nearest_km is None or d < nearest_km:
                nearest_idx, nearest_km = p["index"], d
    if nearest_idx is not None and nearest_km is not None and nearest_km <= 250.0:
        cutoff = nearest_idx
    for p in points:
        p["kind"] = "observed" if p["index"] <= cutoff else "forecast"
    observed = [p for p in points if p["kind"] == "observed"]
    forecast = [p for p in points if p["kind"] == "forecast"]
    if current_lat is None and observed:
        current_lat, current_lon = observed[-1]["lat"], observed[-1]["lon"]
    return {
        "position": {"lat": current_lat, "lon": current_lon},
        "observed_track": observed, "forecast_track": forecast,
        "cones": cones, "current_track_index": cutoff,
        "current_track_distance_km": round(nearest_km, 1) if nearest_km is not None else None,
    }


async def get_cyclone(event_id: str) -> dict[str, Any] | None:
    listing = await list_active()
    entry = next((s for s in listing["systems"] if s["id"] == str(event_id)), None)
    if entry is None:
        return None
    event_url = f"{GDACS_BASE}/events/geteventdata?eventtype=TC&eventid={quote(str(event_id))}"
    event = None
    event_error = None
    try:
        event = (await fetch_json(event_url, ttl=180, source="GDACS (UN/EC JRC)", attempts=1)).data
    except UpstreamError as exc:
        event_error = exc.message
    props = (event or {}).get("properties") or {}
    geometry_url = f"{GDACS_BASE}/polygons/getgeometry?eventtype=TC&eventid={quote(str(event_id))}&episodeid={quote(str(entry.get('episode_id')))}"
    geometry = None
    geometry_error = None
    try:
        geometry = (await fetch_json(str(geometry_url), ttl=180, source="GDACS (UN/EC JRC)", attempts=1)).data
    except UpstreamError as exc:
        geometry_error = exc.message
    parsed = _parse_geometry(geometry or {}, props or {})
    wind_kmh = entry.get("max_wind_kmh")
    try:
        sev = (props.get("severitydata") or {}).get("severity")
        if sev is not None:
            wind_kmh = float(sev)
    except (TypeError, ValueError):
        pass
    wind_kt = kmh_to_kt(wind_kmh)
    lat = parsed["position"]["lat"] if parsed["position"]["lat"] is not None else entry.get("lat")
    lon = parsed["position"]["lon"] if parsed["position"]["lon"] is not None else entry.get("lon")
    if lat is None or lon is None:
        raise UpstreamError("GDACS","No reliable storm position.")
    observed = parsed["observed_track"]
    forecast = parsed["forecast_track"]
    movement = None
    if len(observed) >= 2:
        a, b = observed[-2], observed[-1]
        ta, tb = _parse_time(a["time"]), _parse_time(b["time"])
        dt_h = ((tb - ta).total_seconds() / 3600.0) if (ta and tb) else None
        if dt_h and 0.25 <= dt_h <= 48:
            dist = _haversine_km(a["lat"], a["lon"], b["lat"], b["lon"])
            brg = _bearing(a["lat"], a["lon"], b["lat"], b["lon"])
            movement = {
                "direction_deg": round(brg, 0), "direction_text": compass(brg),
                "speed_kmh": round(dist / dt_h, 1), "speed_kt": round(dist / dt_h / 1.852, 1),
                "from_time": a["time"], "to_time": b["time"],
                "note": "Derived from the last two observed GDACS track points.",
            }
    elif len(observed) == 1 and len(forecast) >= 1:
        a, b = observed[-1], forecast[0]
        ta, tb = _parse_time(a["time"]), _parse_time(b["time"])
        dt_h = ((tb - ta).total_seconds() / 3600.0) if (ta and tb) else None
        if dt_h and dt_h > 0:
            dist = _haversine_km(a["lat"], a["lon"], b["lat"], b["lon"])
            brg = _bearing(a["lat"], a["lon"], b["lat"], b["lon"])
            movement = {
                "direction_deg": round(brg, 0), "direction_text": compass(brg),
                "speed_kmh": round(dist / dt_h, 1), "speed_kt": round(dist / dt_h / 1.852, 1),
                "from_time": a["time"], "to_time": b["time"],
                "note": "Derived from the last observed point and the first official forecast point.",
            }
    updated = _iso(_parse_time(props.get("datemodified"))) or entry.get("updated_at")
    return {
        "id": str(event_id), "episode_id": entry.get("episode_id"), "eventname": entry.get("eventname"),
        "name": entry.get("name"), "source": entry.get("source") or props.get("source"),
        "alert_level": entry.get("alert_level"), "report_url": entry.get("report_url"),
        "current": {
            "lat": lat, "lon": lon, "valid_at": updated,
            "wind_kmh": round(wind_kmh, 1) if wind_kmh is not None else None,
            "wind_kt": round(wind_kt, 1) if wind_kt is not None else None,
            "category": wind_to_category(wind_kt),
            "severity_text": entry.get("severity_text") or (props.get("severitydata") or {}).get("severitytext"),
            "pressure_hpa": None,
            "pressure_note": "Central pressure is not exposed by this GDACS feed.",
            "kind": "official_observation",
        },
        "movement": movement,
        "observed_track": observed, "forecast_track": forecast, "cones": parsed["cones"],
        "provenance": {
            "source": "GDACS (UN/EC JRC), aggregating RSMC/JTWC official advisories",
            "list_url": LIST_URL, "event_url": event_url, "geometry_url": geometry_url,
            "retrieved_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "updated_at": updated, "kind": "official_observation_and_official_forecast",
            "note": "Observed track and current intensity are official advisories. Forecast track and uncertainty cones are official forecasts, shown as supplied. CYCLONE-X has not added model predictions here.",
            "stale": listing.get("stale", False),
            "warnings": [w for w in [event_error, geometry_error] if w],
        },
    }
