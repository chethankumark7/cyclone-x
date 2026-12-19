"""Configuration for the CYCLONE-X backend.

All values can be overridden with environment variables. No secrets are
stored in this file.
"""
from __future__ import annotations

import os
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = BACKEND_ROOT / "data"
CACHE_DIR = DATA_DIR / "cache"
MODELS_DIR = DATA_DIR / "models"
SAMPLES_DIR = DATA_DIR / "samples"

IBTRACS_CSV = CACHE_DIR / "ibtracs_last3years.csv"
STAT_MODEL_PATH = MODELS_DIR / "cyclonex_ridge.json"
CLOUDIE_DIR = MODELS_DIR / "cloudie"
CLOUDIE_CHECKPOINT = CLOUDIE_DIR / "checkpoint.pt"

IBTRACS_URL = os.environ.get(
    "CYCLONEX_IBTRACS_URL",
    "https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.last3years.list.v04r01.csv",
)
GIBS_WMS = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi"
GDACS_BASE = "https://www.gdacs.org/gdacsapi/api"
OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_MARINE_URL = "https://marine-api.open-meteo.com/v1/marine"

# Registry: the frontend never names a model. It calls an application task;
# the registry selects the active provider for that task.
PROVIDER_REGISTRY = {
    "identification": {
        "active": os.environ.get("CYCLONEX_IDENTIFICATION_PROVIDER", "cloudie_gate_v1"),
        "providers": {
            "cloudie_gate_v1": {
                "kind": "external_pretrained_plus_gate",
                "description": "Cloudie infrared cyclone gate + ResNet-18 intensity regressor",
            },
            "cyclonex_ir_v1": {
                "kind": "planned_internal",
                "description": "Planned CYCLONE-X detector trained on INSAT-3D/3DR IR chips",
            },
        },
    },
    "classification": {
        "active": os.environ.get("CYCLONEX_CLASSIFICATION_PROVIDER", "structure_cloudie_v1"),
        "providers": {
            "structure_cloudie_v1": {
                "kind": "derived_from_pretrained",
                "description": "Structure dimensions from Cloudie gate features + wind grouping",
            },
            "cyclonex_structure_v1": {
                "kind": "planned_internal",
                "description": "Planned CYCLONE-X multi-label structure classifier",
            },
        },
    },
    "genesis": {
        "active": os.environ.get("CYCLONEX_GENESIS_PROVIDER", "cyclonex_logistic_v0_1"),
        "providers": {
            "cyclonex_logistic_v0_1": {
                "kind": "internal_trained_baseline",
                "description": "L2 logistic regression on IBTrACS disturbance wind and trend",
            },
        },
    },
    "track": {
        "active": os.environ.get("CYCLONEX_TRACK_PROVIDER", "cyclonex_ridge_track_v0_1"),
        "providers": {
            "cyclonex_ridge_track_v0_1": {
                "kind": "internal_trained_baseline",
                "description": "Ridge regression on previous 12 h motion",
            },
        },
    },
    "intensity": {
        "active": os.environ.get("CYCLONEX_INTENSITY_PROVIDER", "cloudie_resnet18_nasa_v1"),
        "providers": {
            "cloudie_resnet18_nasa_v1": {
                "kind": "external_pretrained",
                "description": "Cloudie ResNet-18 single-frame IR intensity estimation (current intensity)",
            },
            "cyclonex_ridge_intensity_v0_1": {
                "kind": "internal_trained_baseline",
                "description": "Ridge regression intensity change at +24 h and +48 h",
            },
            "cyclonex_convlstm_v1": {
                "kind": "planned_internal",
                "description": "Planned CYCLONE-X multi-frame INSAT IR intensity model",
            },
        },
    },
}

MODEL_DISCLAIMER = (
    "CYCLONE-X is a research demonstration. It is not an operational warning service. "
    "Do not use its outputs for life-safety, navigation, or emergency decisions."
)
