"""NASA GIBS satellite imagery proxies (global MODIS daily textures)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode

from ..config import GIBS_WMS
from .net import UpstreamError, fetch

LAYERS = {
    "truecolor": {
        "layer": "MODIS_Aqua_CorrectedReflectance_TrueColor",
        "format": "image/jpeg",
        "label": "MODIS Aqua corrected reflectance (true colour)",
        "note": "Daily global true-colour composite. It is a polar-orbiting satellite composite, not a live full-disk view. Date is the latest available daily layer.",
    },
    "infrared": {
        "layer": "MODIS_Aqua_Cloud_Top_Temp_Day",
        "format": "image/jpeg",
        "label": "MODIS Aqua cloud-top temperature (day)",
        "note": "Daily global cloud-top temperature composite (infrared proxy). It is not a geostationary IR window channel and is not used as Cloudie model input.",
    },
}


def _wms_url(layer: str, date: str) -> str:
    p = {
        "SERVICE": "WMS", "REQUEST": "GetMap", "VERSION": "1.1.1", "LAYERS": layer,
        "BBOX": "-180,-90,180,90", "SRS": "EPSG:4326", "WIDTH": "2048", "HEIGHT": "1024",
        "FORMAT": "image/jpeg", "TIME": date,
    }
    return f"{GIBS_WMS}?{urlencode(p, safe=':,')}"


async def get_global_texture(kind: str, requested: str | None = None) -> dict[str, Any]:
    if kind not in LAYERS:
        raise UpstreamError("NASA GIBS", f"Unsupported satellite layer '{kind}'.")
    cfg = LAYERS[kind]
    today = datetime.now(timezone.utc).date()
    errors = []
    # GIBS daily layers can lag by 1-2 days. Try the last 7 days.
    for back in range(1 if requested else 7):
        date = requested or (today - timedelta(days=back)).isoformat()
        url = _wms_url(cfg["layer"], date)
        try:
            fetched = await fetch(url, ttl=10800, source="NASA GIBS", attempts=1, accept="image/jpeg")
        except UpstreamError as exc:
            errors.append(exc.message)
            continue
        ct = fetched.data[:3]
        if len(fetched.data) < 25_000 or ct[:2] != b"\xff\xd8":
            # GIBS returns a small transparent JPEG when no imagery exists for that day.
            errors.append(f"no imagery for {date}")
            continue
        return {
            "content": fetched.data, "date": date, "layer": cfg["layer"], "label": cfg["label"],
            "note": cfg["note"], "url": url, "stale": fetched.stale, "fetched_at": fetched.fetched_at,
        }
    raise UpstreamError("NASA GIBS", f"No global {kind} imagery was available for the requested period. " + "; ".join(errors[-2:]))


def _crop_url(layer: str, date: str, bbox: tuple[float, float, float, float]) -> str:
    p = {
        "SERVICE": "WMS", "REQUEST": "GetMap", "VERSION": "1.1.1", "LAYERS": layer,
        "BBOX": ",".join(f"{v:.3f}" for v in bbox), "SRS": "EPSG:4326", "WIDTH": "640", "HEIGHT": "640",
        "FORMAT": "image/jpeg", "TIME": date,
    }
    return f"{GIBS_WMS}?{urlencode(p, safe=':,')}"


async def get_crop(kind: str, lat: float, lon: float, date: str | None = None) -> dict[str, Any]:
    """Return a regional daily MODIS crop around a historical point.

    Daily polar-orbiter composites can have gaps at a given location/date, so
    the requested date and adjacent days are tried. The returned date is the
    date of the image actually served.
    """
    if kind not in LAYERS:
        raise UpstreamError("NASA GIBS", f"Unsupported satellite layer '{kind}'.")
    cfg = LAYERS[kind]
    today = datetime.now(timezone.utc).date()
    if date:
        try:
            target = datetime.strptime(date[:10], "%Y-%m-%d").date()
        except ValueError as exc:
            raise UpstreamError("NASA GIBS", f"Invalid date '{date}'. Use YYYY-MM-DD.") from exc
    else:
        target = today - timedelta(days=1)
    # Keep the date within available daily imagery.
    if target >= today:
        target = today - timedelta(days=1)
    half_lat, half_lon = 11.0, 11.0
    lat0, lat1 = max(-85.0, lat - half_lat), min(85.0, lat + half_lat)
    lon0, lon1 = max(-180.0, lon - half_lon), min(180.0, lon + half_lon)
    bbox = (lon0, lat0, lon1, lat1)
    offsets = [0, -1, 1, -2, 2]
    errors = []
    for off in offsets:
        d = target + timedelta(days=off)
        if d >= today or d > today:
            continue
        ds = d.isoformat()
        url = _crop_url(cfg["layer"], ds, bbox)
        try:
            fetched = await fetch(url, ttl=86400, source="NASA GIBS", attempts=1, accept="image/jpeg")
        except UpstreamError as exc:
            errors.append(exc.message)
            continue
        if len(fetched.data) < 8_000 or fetched.data[:2] != b"\xff\xd8":
            errors.append(f"no imagery at this location for {ds}")
            continue
        return {
            "content": fetched.data, "date": ds, "requested_date": target.isoformat(), "layer": cfg["layer"],
            "label": cfg["label"], "bbox": {"west": lon0, "south": lat0, "east": lon1, "north": lat1},
            "note": "Regional crop from NASA GIBS daily MODIS Aqua composite. Daily polar-orbiting imagery may contain orbital gaps or clouds unrelated to the storm; it is shown as historical imagery and is not used as Cloudie model input.",
            "url": url, "stale": fetched.stale, "fetched_at": fetched.fetched_at,
        }
    raise UpstreamError("NASA GIBS", f"No regional {kind} composite was available near {target.isoformat()}. " + "; ".join(errors[-2:]))
