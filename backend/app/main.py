"""CYCLONE-X FastAPI backend.

Endpoints are stable application-level interfaces. The frontend never calls
an external meteorological API or a model directly.
"""
from __future__ import annotations

import os
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, File, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from asyncio import to_thread, Semaphore
inference_slot = Semaphore(1)
from .config import MODEL_DISCLAIMER, PROVIDER_REGISTRY
from .providers import registry
from .services import gdacs, gibs, ibtracs, meteo
from .services.net import UpstreamError, close_client

MAX_UPLOAD_BYTES = 8 * 1024 * 1024


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    await close_client()


app = FastAPI(
    title="CYCLONE-X API",
    version="0.1.0",
    description="Meteorological intelligence and replaceable-model inference API for CYCLONE-X.",
    lifespan=lifespan,
)
origins = [] if os.getenv("CYCLONEX_PUBLIC") == "1" else os.environ.get("CYCLONEX_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
app.add_middleware(
    CORSMiddleware, allow_origins=[o.strip() for o in origins if o.strip()], allow_methods=["GET","POST"], allow_headers=["Content-Type"],
)


@app.exception_handler(UpstreamError)
async def upstream_error_handler(request, exc: UpstreamError):
    return JSONResponse(
        status_code=502,
        content={"error": {"type": "upstream_unavailable", "source": exc.source, "message": exc.message}},
    )


@app.get("/health")
async def health() -> dict[str, Any]:
    return {"status": "ok", "service": "cyclone-x-api", "version": "0.1.0", "disclaimer": MODEL_DISCLAIMER}


@app.get("/providers")
async def providers() -> dict[str, Any]:
    return await to_thread(registry.registry_snapshot)


@app.get("/weather")
async def weather(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
    name: str = Query("Selected location", max_length=120),
    ocean: bool = Query(False),
) -> dict[str, Any]:
    return await meteo.get_weather(lat, lon, name, ocean=ocean)


@app.get("/weather/grid")
async def weather_grid(
    lat_min: float = Query(..., ge=-90, le=90),
    lat_max: float = Query(..., ge=-90, le=90),
    lon_min: float = Query(..., ge=-180, le=180),
    lon_max: float = Query(..., ge=-180, le=180),
    cols: int = Query(8, ge=2, le=12),
    rows: int = Query(6, ge=2, le=8), marine: bool = False,
) -> dict[str, Any]:
    if lat_max <= lat_min or lon_max <= lon_min:
        return JSONResponse(status_code=422, content={"error": {"type": "invalid_bbox", "message": "lat_max must be greater than lat_min and lon_max greater than lon_min."}})
    return await meteo.get_weather_grid(lat_min, lat_max, lon_min, lon_max, cols=cols, rows=rows, marine=marine)


@app.get("/cyclones/active")
async def active_cyclones() -> dict[str, Any]:
    return await gdacs.list_active()


@app.get("/cyclones/active/{event_id}")
async def active_cyclone(event_id: str) -> Any:
    data = await gdacs.get_cyclone(event_id)
    if data is None:
        return JSONResponse(status_code=404, content={"error": {"type": "not_found", "message": "This cyclone is not in the current GDACS active list."}})
    data["experimental_track"]=registry.advisory_track(data.get("observed_track",[]))
    return data


@app.get("/cyclones/historical")
async def historical_cyclones(limit: int = Query(80, ge=1, le=1000)) -> dict[str, Any]:
    storms = await ibtracs.list_storms(limit=limit)
    return {
        "storms": storms,
        "retrieved_at": ibtracs.archive_info()["archive_downloaded"],
        "provenance": {
            "source": "NOAA NCEI IBTrACS v04r01 (last 3 years list)",
            "url": ibtracs.IBTRACS_URL,
            "kind": "historical_best_track_catalogue",
            "note": "Historical best-track reanalysis. Not live data. Named systems with at least one point at or above 34 kt.",
        },
        **ibtracs.archive_info(),
    }


@app.get("/cyclones/historical/{sid}")
async def historical_cyclone(sid: str, at_index: int | None = Query(None)) -> Any:
    storm = await ibtracs.get_storm(sid)
    if storm is None:
        return JSONResponse(status_code=404, content={"error": {"type": "not_found", "message": f"No historical storm with SID {sid}."}})
    raw = storm.pop("raw")
    max_index = len(raw) - 2
    if at_index is None:
        idx = min(storm["default_analysis_index"], max_index)
    else:
        if at_index < 0 or at_index > max_index:
            return JSONResponse(status_code=422, content={"error": {"type": "invalid_analysis_index", "message": f"at_index must be between 0 and {max_index}."}})
        idx = at_index
    storm["analysis_index"] = idx
    storm["analysis_indices"] = list(range(0, max_index + 1))
    storm["analysis"] = registry.analyze_track_point(raw, idx)
    return storm


@app.post("/lab/analyze")
async def lab_analyze(file: UploadFile = File(...)) -> Any:
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        return JSONResponse(status_code=413, content={"error": {"type": "file_too_large", "message": "Upload an image no larger than 8 MB."}})
    async with inference_slot:
        return await to_thread(registry.analyze_observation, data, filename=file.filename)


@app.get("/satellite/global")
async def satellite_global(kind: str = Query("truecolor"), date: str | None = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$")) -> Any:
    if kind not in gibs.LAYERS:
        return JSONResponse(status_code=422, content={"error": {"type": "invalid_layer", "message": "kind must be 'truecolor' or 'infrared'."}})
    tex = await gibs.get_global_texture(kind, date)
    return Response(
        content=tex["content"], media_type="image/jpeg",
        headers={
            "Cache-Control": "public, max-age=1800",
            "X-CycloneX-Source": "NASA GIBS",
            "X-CycloneX-Layer": tex["layer"],
            "X-CycloneX-Date": tex["date"],
            "X-CycloneX-Stale": "1" if tex["stale"] else "0",
        },
    )


@app.get("/satellite/crop")
async def satellite_crop(
    lat: float = Query(..., ge=-85, le=85),
    lon: float = Query(..., ge=-180, le=180),
    date: str | None = Query(None),
    kind: str = Query("truecolor"),
) -> Any:
    if kind not in gibs.LAYERS:
        return JSONResponse(status_code=422, content={"error": {"type": "invalid_layer", "message": "kind must be 'truecolor' or 'infrared'."}})
    tex = await gibs.get_crop(kind, lat, lon, date)
    return Response(
        content=tex["content"], media_type="image/jpeg",
        headers={
            "Cache-Control": "public, max-age=86400",
            "X-CycloneX-Source": "NASA GIBS",
            "X-CycloneX-Layer": tex["layer"],
            "X-CycloneX-Date": tex["date"],
            "X-CycloneX-Requested-Date": tex["requested_date"],
            "X-CycloneX-Stale": "1" if tex["stale"] else "0",
        },
    )


@app.get("/config")
async def public_config() -> dict[str, Any]:
    return {
        "provider_registry": PROVIDER_REGISTRY,
        "active_cyclone_source": "GDACS (UN/EC JRC)",
        "weather_source": "Open-Meteo",
        "historical_source": "NOAA NCEI IBTrACS v04r01",
        "satellite_source": "NASA GIBS",
        "note": "Hugging Face hosts the Cloudie checkpoint. INDIA IMD API was not used because its public endpoints require an API key.",
        "disclaimer": MODEL_DISCLAIMER,
    }


from datetime import datetime,timezone

@app.get("/environment")
async def environment(lat:float=Query(...,ge=-90,le=90),lon:float=Query(...,ge=-180,le=180),at:datetime|None=None):
    if at and at.tzinfo:
        at=at.astimezone(timezone.utc)
    return await meteo.environment(lat,lon,at)
