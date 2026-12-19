"""Cloudie: external pretrained infrared cyclone intensity estimator.

Model: Cloudie NASA ResNet-18 checkpoint (single frame, 366x366 reduction).
Upstream: https://github.com/AnleaMJ/cloudie (MIT)
Weights: https://huggingface.co/Anlea/cloudie-weights
Run: nasa-resnet18-20261121T180837Z-1795284517431658868-03243d0d

Upstream model card reports held-out test MAE 9.13 kt, RMSE 12.55 kt.
The checkpoint is a research prototype, not an operational forecast.
"""
from __future__ import annotations

import hashlib
import io
import math
import threading
from typing import Any

import numpy as np
from PIL import Image, UnidentifiedImageError

from ..categories import CLOUDIE_LABELS, THRESHOLDS, wind_to_category
from ..config import CLOUDIE_CHECKPOINT
from .base import model_meta, now_iso
from .cloudie_gate import CycloneImageGate, GateSettings

RUN_ID = "nasa-resnet18-20261121T180837Z-1795284517431658868-03243d0d"
SOURCE_URL = "https://huggingface.co/Anlea/cloudie-weights"
CODE_URL = "https://github.com/AnleaMJ/cloudie"

# Values from the checkpoint's resolved_config.yaml (predict.gate).
GATE_CONFIG = {
    "predict": {
        "gate": {
            "refusal": "not a tropical cyclone IR image",
            "grayscale_tolerance": 0.08, "min_std": 0.02, "min_symmetry": 0.45,
            "min_cold_concentration": 0.36, "cold_radius_fraction": 0.45,
            "cold_tail_fraction": 0.25, "cold_value": "auto", "eye_radius_fraction": 0.12,
            "eyewall_outer_fraction": 0.32, "outer_inner_fraction": 0.55,
            "outer_outer_fraction": 0.95, "min_wall_contrast": 0.45, "radial_bins": 8,
            "max_dropout_std_kt": 50.0, "concentration_reference": 0.75,
        }
    }
}
INPUT_SIZE = 366
MC_PASSES = 16
MAX_UPLOAD_BYTES = 8 * 1024 * 1024

_LOCK = threading.Lock()
_SERVICE: "CloudieService | None" = None


def _sha256(path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


class CloudieService:
    def __init__(self) -> None:
        self.settings = GateSettings.from_config(GATE_CONFIG)
        self._model = None
        self._torch = None
        self._head = None
        self._meta: dict[str, Any] = {}
        self._load_error: str | None = None
        self.load()

    def load(self) -> None:
        try:
            import os
            if os.getenv("CX_ONNX") == "1":
                import json
                import onnxruntime as ort
                path = CLOUDIE_CHECKPOINT.with_name("encoder.onnx")
                self._meta = json.loads(path.with_suffix(".json").read_text(encoding="utf8"))
                if _sha256(path) != self._meta["encoder_sha256"]:
                    raise ValueError("Unexpected encoder digest")
                with np.load(path.with_suffix(".npz")) as weights:
                    self._head = dict(weights)
                options = ort.SessionOptions()
                options.intra_op_num_threads = options.inter_op_num_threads = 1
                options.enable_cpu_mem_arena = False
                options.enable_mem_pattern = False
                options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
                self._model = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])
                return
            import torch
            from torch import nn
            from torchvision.models import resnet18

            import hashlib
            if hashlib.sha256(CLOUDIE_CHECKPOINT.read_bytes()).hexdigest() != "9fe278abde42239656706ca75c65e1a17ab9af2f729066f5a0a00316e8114bec":
                raise ValueError("Unexpected checkpoint digest")
            ckpt = torch.load(str(CLOUDIE_CHECKPOINT), map_location="cpu", weights_only=False)
            state = ckpt["state_dict"]
            n_classes = int(ckpt.get("n_classes", 5))
            dropout = float(ckpt.get("dropout", 0.3))

            class Backbone(nn.Module):
                def __init__(self) -> None:
                    super().__init__()
                    b = resnet18(weights=None)
                    b.avgpool = nn.AdaptiveAvgPool2d(1)
                    b.fc = nn.Identity()
                    self.backbone = b
                    self.head = nn.Sequential(nn.Dropout(dropout), nn.Linear(512, 1))

                def encode(self, x):
                    if x.shape[1] == 1:
                        x = x.repeat(1, 3, 1, 1)
                    return self.backbone(x)

            class Net(nn.Module):
                def __init__(self) -> None:
                    super().__init__()
                    self.backbone = Backbone()
                    self.class_head = nn.Linear(512, n_classes)

                def forward(self, x):
                    f = self.backbone.encode(x)
                    return self.backbone.head(f), self.class_head(f)

            net = Net()
            net.load_state_dict(state, strict=True)
            net.eval()
            try:
                torch.set_num_threads(max(1, min(4, torch.get_num_threads())))
            except Exception:  # noqa: BLE001
                pass
            self._torch = torch
            self._model = net
            self._meta = {
                "norm_mean": float(ckpt["norm_mean"]), "norm_std": float(ckpt["norm_std"]),
                "n_frames": int(ckpt.get("n_frames", 1)), "class_names": list(ckpt.get("class_names", [])),
                "edges_kt": list(ckpt.get("edges_kt", THRESHOLDS)), "is_synthetic": bool(ckpt.get("is_synthetic")),
                "best_val_mae": ckpt.get("best_val_mae"), "run_id": ckpt.get("run_id", RUN_ID),
                "dataset": ckpt.get("dataset", "nasa"), "n_classes": n_classes,
                "checkpoint_sha256": _sha256(CLOUDIE_CHECKPOINT),
            }
        except Exception as exc:  # noqa: BLE001
            self._load_error = f"{type(exc).__name__}: {exc}"
            self._model = None

    @property
    def available(self) -> bool:
        return self._model is not None

    def metadata(self, kind: str = "external_pretrained") -> dict[str, Any]:
        return model_meta(
            provider="cloudie",
            model=f"cloudie-{self._meta.get('dataset', 'nasa')}-resnet18",
            version=RUN_ID,
            kind=kind,
            license="MIT · AnleaMJ / Anlea, Cloudie weights, Hugging Face revision b6029f1",
            source_url=SOURCE_URL,
            calibrated=False,
            notes="Single-channel greyscale infrared image expected. Research prototype, not an operational forecast. "
                  "Wind is the model's regression output; the auxiliary class head is shown separately.",
            metrics={
                "held_out_test_mae_kt": 9.13, "held_out_test_rmse_kt": 12.55,
                "checkpoint_best_val_mae_kt": self._meta.get("best_val_mae"),
                "metric_source": "https://huggingface.co/Anlea/cloudie-weights model card, NASA run",
                "checkpoint_sha256": self._meta.get("checkpoint_sha256"),
                "training_dataset": "NASA TCIR single-channel IR chips (upstream run)",
            },
        )

    def _invalid(self, message: str) -> dict[str, Any]:
        return {
            "ok": False, "status": "invalid_input", "reason": message, "message": message,
            "model": self.metadata(), "retrieved_at": now_iso(),
        }

    def analyze(self, image_bytes: bytes) -> dict[str, Any]:
        if self._model is None:
            return {
                "ok": False, "status": "model_unavailable",
                "reason": f"Cloudie checkpoint could not be loaded: {self._load_error}",
                "message": "The intensity model is unavailable. No estimate was produced.",
                "model": self.metadata(), "retrieved_at": now_iso(),
            }
        if not image_bytes:
            return self._invalid("The uploaded file is empty.")
        if len(image_bytes) > MAX_UPLOAD_BYTES:
            return self._invalid("The uploaded file is larger than 8 MB.")
        try:
            img = Image.open(io.BytesIO(image_bytes))
            if img.width>4096 or img.height>4096:
                return self._invalid("Image exceeds the 4096 pixel dimension limit.")
            if img.width * img.height > 2_000_000:
                return self._invalid("Use a storm-centred crop of up to 2 megapixels.")
            img.load()
        except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
            return self._invalid("This file is not a readable JPEG or PNG image.")
        if img.format not in ("JPEG", "PNG"):
            return self._invalid(f"Unsupported image format '{img.format}'. Upload a grey infrared JPEG or PNG frame.")
        if img.width < 64 or img.height < 64:
            return self._invalid("The image is too small. Upload a greyscale infrared cyclone crop of at least 64×64 pixels.")
        if img.width > 4096 or img.height > 4096:
            return self._invalid("The image is larger than 4096×4096 pixels. Upload a storm-centred crop.")
        if img.mode not in ("L", "RGB", "RGBA"):
            img = img.convert("RGB")
        arr = np.asarray(img)

        report = CycloneImageGate.assess(arr, self.settings)
        gate = {
            "accepted": bool(report.accepted), "reason": report.reason, "score": round(float(report.score), 3),
            "features": {k: round(float(v), 3) for k, v in report.feature_map().items()},
            "polarity": report.polarity,
        }
        if not report.accepted:
            return {
                "ok": False, "status": "gate_rejected", "reason": report.reason,
                "message": "The infrared cyclone gate did not accept this frame, so no wind estimate was produced.",
                "gate": gate, "model": self.metadata(), "retrieved_at": now_iso(),
                "preprocessing": "Greyscale check, cold-core concentration, radial symmetry and eyewall contrast; no network inference was run.",
            }

        # Prepare the gate's grayscale field on the checkpoint's 366x366 grid.
        field = np.asarray(report.field, dtype=np.float32)
        field = np.where(np.isfinite(field), field, self._meta["norm_mean"]).astype(np.float32)
        pil = Image.fromarray(field, mode="F").resize((INPUT_SIZE, INPUT_SIZE), Image.Resampling.BILINEAR)
        x = (np.asarray(pil, dtype=np.float32) - self._meta["norm_mean"]) / self._meta["norm_std"]
        try:
            if self._head is not None:
                # Same trained layers and normalization as PyTorch, with head-only MC dropout.
                h = self._head
                image = np.repeat(x[None, None], 3, axis=1)
                features = self._model.run(None, {"image": image})[0][0]
                wind_raw = float(h["w"][0] @ features + h["b"][0])
                logits = h["cw"] @ features + h["cb"]
                exp = np.exp(logits - logits.max())
                probs = (exp / exp.sum()).astype(float)
                keep = 1 - float(h["p"])
                mask = np.random.default_rng().random((MC_PASSES, features.size)) < keep
                samples = ((mask * features / keep) @ h["w"][0] + h["b"][0]).tolist()
            else:
                torch = self._torch
                tensor = torch.from_numpy(x)[None, None, :, :]
                model = self._model
    
                with torch.no_grad():
                    # ResNet and batch normalization stay in eval mode. Only the final head uses dropout.
                    features = model.backbone.encode(tensor)
                    wind_t, logits = model.backbone.head(features), model.class_head(features)
                    probs = torch.softmax(logits, dim=1)[0].cpu().numpy().astype(float)
                    wind_raw = float(wind_t[0, 0].item())
                # Monte Carlo dropout: dropout active, batch-norm frozen in eval mode.
                model.eval()
                for mod in model.modules():
                    if isinstance(mod, torch.nn.Dropout):
                        mod.train()
                samples = []
                with torch.no_grad():
                    for _ in range(MC_PASSES):
                        w = model.backbone.head(features)
                        samples.append(float(w[0, 0].item()))
                model.eval()
        except Exception as exc:
            if self._torch is not None:
                self._model.eval()
            return {
                "ok": False, "status": "inference_error",
                "reason": f"Inference failed: {type(exc).__name__}: {exc}",
                "message": "The model could not complete inference. No estimate was produced.",
                "gate": gate, "model": self.metadata(), "retrieved_at": now_iso(),
            }

        wind_kt = round(max(0.0, min(200.0, wind_raw)), 1)
        dropout_std = float(np.std(samples)) if samples else 0.0
        cat = wind_to_category(wind_kt)
        # Link the knot category to the checkpoint's auxiliary class index.
        if cat["code"] in ("disturbance", "depression"):
            class_idx = 0
        elif cat["code"] == "tropical_storm":
            class_idx = 1
        elif cat["code"] == "severe":
            class_idx = 2
        elif cat["code"] == "very_severe":
            class_idx = 3
        else:
            class_idx = 4
        class_prob = float(probs[class_idx]) if len(probs) > class_idx else 0.0
        class_names = ["D_DD", "CS", "SCS", "VSCS", "ESCS_SUCS"]
        confidence = 0.35 * class_prob + 0.25 * float(report.score) + 0.40 * max(0.0, 1.0 - dropout_std / 25.0)
        confidence = round(max(0.0, min(1.0, confidence)), 3)
        return {
            "ok": True, "status": "ok", "message": "Cloudie produced an infrared intensity estimate.",
            "wind_kt": wind_kt, "wind_kmh": round(wind_kt * 1.852, 1),
            "wind_kt_raw": round(wind_raw, 2),
            "category_code": cat["code"], "category_label": cat["label"],
            "category_thresholds_kt": THRESHOLDS,
            "class_probs": {class_names[i]: round(float(p), 4) for i, p in enumerate(probs) if i < len(class_names)},
            "class_argmax": class_names[int(np.argmax(probs))] if len(probs) else None,
            "class_head_note": "Auxiliary class-head probabilities are shown for transparency; the category label uses the regressed wind and CYCLONE-X knot grouping.",
            "dropout_std_kt": round(dropout_std, 2), "mc_passes": MC_PASSES,
            "confidence": confidence, "confidence_status": "uncalibrated",
            "gate": gate,
            "preprocessing": f"Grey IR field resized to {INPUT_SIZE}×{INPUT_SIZE}; z-score with checkpoint training stats (mean {self._meta['norm_mean']:.2f}, std {self._meta['norm_std']:.2f}); {MC_PASSES} Monte Carlo dropout passes.",
            "model": self.metadata(), "retrieved_at": now_iso(),
            "input": {"width": img.width, "height": img.height, "format": img.format, "mode": img.mode},
        }


def get_cloudie() -> CloudieService:
    global _SERVICE
    if _SERVICE is None:
        with _LOCK:
            if _SERVICE is None:
                _SERVICE = CloudieService()
    return _SERVICE
