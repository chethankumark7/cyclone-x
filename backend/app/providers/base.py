"""Common provider contract helpers.

Every provider returns stable application-level fields. The frontend never
imports model code or reads a model checkpoint. To replace a model, register
a new provider with the same output contract and change the registry entry.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from ..config import MODEL_DISCLAIMER


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def model_meta(
    *,
    provider: str,
    model: str,
    version: str,
    kind: str,
    license: str,
    source_url: str | None = None,
    calibrated: bool = False,
    notes: str | None = None,
    metrics: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        "provider": provider, "model": model, "version": version, "kind": kind,
        "license": license, "source_url": source_url, "calibrated": calibrated,
        "notes": notes, "metrics": metrics or {}, "disclaimer": MODEL_DISCLAIMER,
    }


def unavailable(model: dict[str, Any], reason: str, *, extra: dict[str, Any] | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {"available": False, "reason": reason, "model": model, "retrieved_at": now_iso()}
    if extra:
        out.update(extra)
    return out
