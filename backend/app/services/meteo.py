"""Weather and ocean data from Open-Meteo.

Open-Meteo is a public model-data API. Its "current" values are model
output, not weather-station observations. Every response keeps that
distinction and marks missing values as unavailable.
"""
from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlencode

from ..categories import compass
from ..config import OPEN_METEO_MARINE_URL, OPEN_METEO_URL
from .net import Fetched, UpstreamError, fetch_json

CURRENT_VARS = [
    "temperature_2m", "relative_humidity_2m", "wind_speed_10m", "wind_direction_10m",
    "wind_gusts_10m", "pressure_msl", "surface_pressure", "precipitation", "cloud_cover", "visibility",
    "wind_speed_850hPa", "wind_direction_850hPa", "wind_speed_200hPa",
    "wind_direction_200hPa", "relative_humidity_700hPa",
]
HOURLY_VARS = ["temperature_2m", "precipitation", "wind_speed_10m", "cloud_cover"]
GRID_VARS = [
    "temperature_2m", "wind_speed_10m", "wind_direction_10m", "precipitation",
    "surface_pressure", "cloud_cover", "relative_humidity_2m",
]


def _url(base: str, **params: Any) -> str:
    return f"{base}?{urlencode(params, safe=':,')}"


def _current(url: str) -> str:
    return _url(url, latitude=0, longitude=0).split("?")[0]  # unused helper guard


def _wind_vector(speed_kmh: float | None, direction_from_deg: float | None) -> tuple[float, float] | None:
    """Return (u east, v north) in m/s from meteorological wind direction."""
    if speed_kmh is None or direction_from_deg is None:
        return None
    s = float(speed_kmh) / 3.6
    rad = math.radians(float(direction_from_deg))
    return (-s * math.sin(rad), -s * math.cos(rad))


def _param(key, label, value, unit, *, kind="model_current", source="Open-Meteo forecast API", valid_at=None,
           min_v=None, max_v=None, note=None, available=None, unavailable_reason=None, direction_text=None, display=None):
    ok = available if available is not None else value is not None
    if ok and display is None:
        if value is None:
            ok = False
        elif abs(float(value)) >= 100:
            display = f"{float(value):,.0f}"
        else:
            display = f"{float(value):.1f}".rstrip("0").rstrip(".")
    return {
        "key": key, "label": label, "value": value if ok else None, "display": display if ok else None,
        "unit": unit, "available": bool(ok), "kind": kind, "source": source, "valid_at": valid_at,
        "min": min_v, "max": max_v, "note": note, "direction_text": direction_text,
        "unavailable_reason": None if ok else (unavailable_reason or "The data source did not return this value for this location."),
    }


async def get_weather(lat: float, lon: float, name: str, *, ocean: bool = False) -> dict[str, Any]:
    params = {
        "latitude": round(float(lat), 4), "longitude": round(float(lon), 4),
        "current": ",".join(CURRENT_VARS), "hourly": ",".join(HOURLY_VARS),
        "past_days":1, "forecast_days": 2, "timezone": "GMT",
    }
    url = _url(OPEN_METEO_URL, **params)
    try:
        fetched = await fetch_json(url, ttl=600, source="Open-Meteo forecast API")
    except UpstreamError as exc:
        if not ocean:
            raise
        fetched = Fetched({},True,utc_now())
        forecast_error = exc.message
    else:
        forecast_error = None
    data = fetched.data
    if not isinstance(data,dict) or not isinstance(data.get("current",{}),dict):
        raise UpstreamError("Open-Meteo","Invalid weather response")
    current = data.get("current") or {}
    if any(k in current and current[k] is not None and not isinstance(current[k],(int,float)) for k in CURRENT_VARS):
        raise UpstreamError("Open-Meteo forecast API","Non-numeric current field.")
    units = data.get("current_units") or {}
    valid_at = current.get("time")
    if valid_at and "T" in valid_at and len(valid_at) == 16:
        valid_at += "Z"
    acc_lat = data.get("latitude", lat)
    acc_lon = data.get("longitude", lon)
    elevation = data.get("elevation")

    # Trends: next 24 hourly values starting at the current hour.
    hourly = data.get("hourly") or {}
    times = hourly.get("time") or []
    start = 0
    if valid_at:
        hour_key = valid_at[:13] + ":00"
        for i, t in enumerate(times):
            if t >= hour_key:
                start = i
                break
    sl = slice(start, start + 24)
    trend = {
        "time": [t + "Z" if len(t) == 16 else t for t in times[sl]],
        "temperature_c": (hourly.get("temperature_2m") or [])[sl],
        "precipitation_mm": (hourly.get("precipitation") or [])[sl],
        "wind_kmh": (hourly.get("wind_speed_10m") or [])[sl],
        "cloud_cover_pct": (hourly.get("cloud_cover") or [])[sl],
    }

    # Marine values: only request them for ocean points.
    marine = None
    marine_stale = False
    marine_error = None
    marine_url = _url(
        OPEN_METEO_MARINE_URL, latitude=round(float(lat), 4), longitude=round(float(lon), 4),
        current="wave_height,sea_surface_temperature", timezone="GMT",
    )
    if ocean:
        try:
            mf = await fetch_json(marine_url, ttl=900, source="Open-Meteo marine API")
            if not isinstance(mf.data,dict) or not isinstance(mf.data.get("current"),dict):
                raise UpstreamError("Open-Meteo marine API","Invalid marine response.")
            marine = mf.data.get("current") or {}
            marine_stale = mf.stale
        except UpstreamError as exc:
            marine_error = exc.message

    # Derived 200-850 hPa bulk vertical wind shear.
    w850 = _wind_vector(current.get("wind_speed_850hPa"), current.get("wind_direction_850hPa"))
    w200 = _wind_vector(current.get("wind_speed_200hPa"), current.get("wind_direction_200hPa"))
    shear_ms = shear_dir = None
    if w850 is not None and w200 is not None:
        du, dv = w200[0] - w850[0], w200[1] - w850[1]
        shear_ms = round(math.hypot(du, dv), 1)
        shear_dir = round((math.degrees(math.atan2(du, dv)) + 360.0) % 360.0, 0)  # direction shear points toward

    params_out: list[dict[str, Any]] = []

    def add_current(key, label, unit, min_v, max_v, note=None, scale=1.0, signed=False):
        v = current.get(key)
        if v is not None:
            v = float(v) * scale
            v = round(v, 1)
        return _param(key, label, v, unit, kind="model_current", valid_at=valid_at, min_v=min_v, max_v=max_v,
                      note=note, display=(f"{v:+.1f}" if (signed and v is not None) else None))

    params_out.append(add_current("temperature_2m", "Temperature (2 m)", "°C", -10, 50,
                                  "Air temperature 2 m above the model surface."))
    params_out.append(add_current("relative_humidity_2m", "Relative humidity (2 m)", "%", 0, 100,
                                  "Relative humidity of the air near the surface."))
    wind = add_current("wind_speed_10m", "Wind speed (10 m)", "km/h", 0, 150,
                       "10 m wind speed from the Open-Meteo model.")
    params_out.append(wind)
    wd = current.get("wind_direction_10m")
    params_out.append(_param(
        "wind_direction_10m", "Wind direction (10 m)", float(wd) if wd is not None else None, "°",
        kind="model_current", valid_at=valid_at, min_v=0, max_v=360,
        direction_text=compass(wd), display=(f"{float(wd):.0f}° {compass(wd)}" if wd is not None else None),
        note="Meteorological convention: the direction the wind blows from.",
    ))
    params_out.append(add_current("wind_gusts_10m","Wind gust (10 m)","km/h",0,220))
    params_out.append(add_current("pressure_msl","Mean sea-level pressure","hPa",900,1080))
    params_out.append(_param("vorticity","Relative vorticity",None,"s⁻¹",valid_at=valid_at,unavailable_reason="No validated local horizontal velocity gradient."))
    params_out.append(_param("cloud_top","Cloud-top temperature",None,"K",source="NASA GIBS",kind="imagery",unavailable_reason="Rendered MODIS layer has no numeric point retrieval."))
    params_out.append(add_current("surface_pressure", "Surface pressure", "hPa", 850, 1080,
                                  "Model surface pressure, not reduced to mean sea level."))
    params_out.append(add_current("precipitation", "Current precipitation", "mm", 0, 100,
                                  "Open-Meteo current precipitation field for the valid time."))
    params_out.append(add_current("cloud_cover", "Cloud cover", "%", 0, 100,
                                  "Total cloud cover fraction in the model column."))

    # Sea surface temperature and wave height.
    sst = (marine or {}).get("sea_surface_temperature")
    params_out.append(_param(
        "sea_surface_temperature", "Sea surface temperature", float(sst) if sst is not None else None, "°C",
        kind="model_current", source="Open-Meteo marine API", valid_at=((marine["time"]+"Z") if marine and marine.get("time") else None), min_v=0, max_v=36,
        note="Ocean model surface temperature at the nearest marine grid point.",
        unavailable_reason=(marine_error or ("No marine cell value returned." if ocean else "Ocean fields are only requested for ocean points. Select an ocean region such as the Bay of Bengal or Arabian Sea.")),
    ))
    wave = (marine or {}).get("wave_height")
    params_out.append(_param(
        "wave_height", "Significant wave height", float(wave) if wave is not None else None, "m",
        kind="model_current", source="Open-Meteo marine API", valid_at=((marine["time"]+"Z") if marine and marine.get("time") else None), min_v=0, max_v=15,
        note="Significant wave height (mean of the highest third of waves).",
        unavailable_reason=(marine_error or ("No marine cell value returned." if ocean else "Ocean fields are only requested for ocean points. Select an ocean region such as the Bay of Bengal or Arabian Sea.")),
    ))

    params_out.append(_param(
        "vertical_wind_shear", "Vertical wind shear (200–850 hPa)", shear_ms, "m/s",
        kind="derived", source="Derived from Open-Meteo pressure-level winds", valid_at=valid_at,
        min_v=0, max_v=40,
        direction_text=compass(shear_dir) if shear_dir is not None else None,
        note="Magnitude of the vector difference between 200 hPa and 850 hPa winds. Deep-layer shear; not a forecast of intensity.",
        unavailable_reason="Pressure-level winds were not available for this point.",
    ))
    rh700 = current.get("relative_humidity_700hPa")
    params_out.append(_param(
        "relative_humidity_700hPa", "Mid-level moisture (700 hPa)", float(rh700) if rh700 is not None else None, "%",
        kind="model_current", valid_at=valid_at, min_v=0, max_v=100,
        note="Relative humidity at 700 hPa. A simple moisture indicator, not total precipitable water.",
    ))
    vis = current.get("visibility")
    params_out.append(_param(
        "visibility", "Visibility", (round(float(vis) / 1000.0, 1) if vis is not None else None), "km",
        kind="model_current", valid_at=valid_at, min_v=0, max_v=50,
        note="Horizontal visibility from the Open-Meteo model.",
    ))

    if forecast_error:
        for item in params_out:
            if "Open-Meteo" in item["source"] and "marine" not in item["source"]:
                item["unavailable_reason"] = forecast_error
    stale = fetched.stale or marine_stale
    return {
        "location": {"name": name, "lat": float(lat), "lon": float(lon), "ocean": ocean,
                     "resolved_lat": acc_lat, "resolved_lon": acc_lon, "elevation_m": elevation},
        "provider": "Open-Meteo (forecast API + marine API)",
        "provenance": {
            "weather_url": url, "marine_url": marine_url if ocean else None,
            "retrieved_at": fetched.fetched_at, "kind": "model_analysis_and_forecast",
            "attribution": "Weather data by Open-Meteo.com (CC BY 4.0). Free API, non-commercial use.",
            "stale": stale,
        },
        "time": {"valid_at": valid_at, "retrieved_at": fetched.fetched_at, "timezone": "UTC",
                 "kind": "model_analysis", "forecast_horizon_hours": 48},
        "parameters": params_out, "history":{k:v[max(0,start-24):start] for k,v in hourly.items() if isinstance(v,list)},
        "trend": trend,
        "stale": stale,
        "note": "Open-Meteo current values are model output, not direct station observations. Units: wind km/h, pressure hPa, visibility km, shear m/s.",
    }


async def get_weather_grid(lat_min: float, lat_max: float, lon_min: float, lon_max: float,
                           cols: int = 8, rows: int = 6, marine: bool=False) -> dict[str, Any]:
    lat_min, lat_max = max(-80.0, min(lat_min, lat_max)), min(80.0, max(lat_min, lat_max))
    lon_min, lon_max = max(-180.0, min(lon_min, lon_max)), min(180.0, max(lon_min, lon_max))
    cols = max(2, min(int(cols), 12))
    rows = max(2, min(int(rows), 8))
    latitudes: list[float] = []
    longitudes: list[float] = []
    for r in range(rows):
        lat = lat_max - (lat_max - lat_min) * r / (rows - 1)
        for c in range(cols):
            lon = lon_min + (lon_max - lon_min) * c / (cols - 1)
            latitudes.append(round(lat, 3))
            longitudes.append(round(lon, 3))
    url = _url(
        OPEN_METEO_MARINE_URL if marine else OPEN_METEO_URL, latitude=",".join(str(x) for x in latitudes), longitude=",".join(str(x) for x in longitudes),
        current="sea_surface_temperature" if marine else ",".join(GRID_VARS), timezone="GMT",
    )
    fetched = await fetch_json(url, ttl=900, source="Open-Meteo marine API" if marine else "Open-Meteo forecast API")
    data = fetched.data
    items = data if isinstance(data, list) else [data]
    if len(items) != len(latitudes):
        raise UpstreamError("Open-Meteo forecast API", "Grid response size does not match the requested grid.")
    points = []
    for item in items:
        if not isinstance(item,dict) or not isinstance(item.get("current"),dict) or not all(isinstance(item.get(k),(float,int)) for k in ("latitude","longitude")):
            raise UpstreamError("Open-Meteo","Invalid location or missing grid fields.")
        cur = item.get("current") or {}
        points.append({
            "lat": float(item.get("latitude")), "lon": float(item.get("longitude")),
            "sst_c":cur.get("sea_surface_temperature"), "temperature_c": cur.get("temperature_2m"), "wind_kmh": cur.get("wind_speed_10m"),
            "wind_direction_deg": cur.get("wind_direction_10m"), "precipitation_mm": cur.get("precipitation"),
            "pressure_hpa": cur.get("surface_pressure"), "cloud_cover_pct": cur.get("cloud_cover"),
            "humidity_pct": cur.get("relative_humidity_2m"),
        })
    valid_at = (items[0].get("current") or {}).get("time") if items else None
    if valid_at and len(valid_at) == 16:
        valid_at += "Z"
    return {
        "bbox": {"lat_min": lat_min, "lat_max": lat_max, "lon_min": lon_min, "lon_max": lon_max},
        "grid": {"cols": cols, "rows": rows}, "points": points,
        "valid_at": valid_at, "retrieved_at": fetched.fetched_at, "stale": fetched.stale,
        "source": "Open-Meteo marine API" if marine else "Open-Meteo forecast API (model output)",
        "layers": {
            "temperature": {"unit": "°C", "label": "Temperature (2 m)", "min": -10, "max": 45},
            "wind": {"unit": "km/h", "label": "Wind speed (10 m)", "min": 0, "max": 120},
            "precipitation": {"unit": "mm", "label": "Current precipitation", "min": 0, "max": 20},
            "pressure": {"unit": "hPa", "label": "Surface pressure", "min": 980, "max": 1035},
            "cloud": {"unit": "%", "label": "Cloud cover", "min": 0, "max": 100},
        },
        "note": "Model grid sampled from Open-Meteo. Nearest model grid cell values, not station observations.",
    }


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def vorticity(points,cols,rows):
    """Vertical curl on a sphere from a local north-first model stencil."""
    mid=(rows//2)*cols+cols//2
    n,s,w,e=(points[j] for j in [mid-cols,mid+cols,mid-1,mid+1])
    pairs=[_wind_vector(p["wind_kmh"],p["wind_direction_deg"]) for p in (n,s,w,e)]
    if None in pairs:
        return None
    dy=math.radians(n["lat"]-s["lat"])
    dx=math.radians(e["lon"]-w["lon"])
    if dx<=0 or dy<=0:
        return None
    a,b,c,d=pairs
    gradient=(a[0]*math.cos(math.radians(n["lat"]))-b[0]*math.cos(math.radians(s["lat"])))/dy
    return round(((d[1]-c[1])/dx-gradient)/(6371000*math.cos(math.radians(points[mid]["lat"]))),9)


async def environment(lat,lon,stamp):
    from datetime import datetime
    if abs(lat)>75 or abs(lon)>175:
        raise UpstreamError("Open-Meteo","Regional stencil crosses map bounds.")
    size=5
    step=1.5 if stamp else .5
    coords=[(round(lat+(2-i)*step,3),round(lon+(j-2)*step,3)) for i in range(size) for j in range(size)]
    fields="wind_speed_10m,wind_direction_10m,temperature_2m,relative_humidity_2m,pressure_msl,surface_pressure,cloud_cover,precipitation"
    if stamp:
        day=stamp.date().isoformat()
        base="https://archive-api.open-meteo.com/v1/archive"
        opts=dict(hourly=fields,start_date=day,end_date=day)
        source="Open-Meteo historical reanalysis"
    else:
        base=OPEN_METEO_URL
        opts=dict(current=fields)
        source="Open-Meteo forecast model"
    url=_url(base,latitude=",".join(str(c[0]) for c in coords),longitude=",".join(str(c[1]) for c in coords),timezone="GMT",**opts)
    fetched=await fetch_json(url,ttl=86400 if stamp else 900,source=source,attempts=2)
    if not isinstance(fetched.data,list) or len(fetched.data)!=len(coords):
        raise UpstreamError(source,"Incomplete regional grid.")
    points=[]
    try:
        for i,item in enumerate(fetched.data):
            if stamp:
                key=stamp.strftime("%Y-%m-%dT%H:00")
                idx=item["hourly"]["time"].index(key)
                values={k:v[idx] for k,v in item["hourly"].items()}
            else:
                values=item["current"]
            if i==12:
                centre=values
                units=item["hourly_units" if stamp else "current_units"]
            points.append(dict(lat=item["latitude"],lon=item["longitude"],wind_kmh=values["wind_speed_10m"],
                               wind_direction_deg=values["wind_direction_10m"],cloud_cover_pct=values["cloud_cover"]))
    except (KeyError,ValueError,IndexError,TypeError) as exc:
        raise UpstreamError(source,"Missing time or variables.") from exc
    return dict(source=source,valid_at=centre["time"]+"Z",retrieved_at=fetched.fetched_at,stale=fetched.stale,
                grid=dict(cols=size,rows=size),points=points,bbox=dict(lat_max=lat+step*2,lat_min=lat-step*2,
                lon_min=lon-step*2,lon_max=lon+step*2),values=centre,units=units,vorticity=vorticity(points,size,size))
