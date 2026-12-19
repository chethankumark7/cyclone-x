"""Infrared cyclone image gate.

Vendored from AnleaMJ/cloudie (MIT License), src/inference.py, lines 73-444.
Upstream: https://github.com/AnleaMJ/cloudie
The gate decides whether a single-channel IR frame is a plausible tropical
cyclone image. It refuses colour-enhanced imagery, flat frames, and frames
without a cold, radially organized core. It is used here before Cloudie
inference and as the first stage of CYCLONE-X identification.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

def _section(config: dict, *keys: str):
    cursor = config
    walked: list[str] = []
    for key in keys:
        walked.append(key)
        if not isinstance(cursor, dict) or key not in cursor:
            raise ValueError(f"config {'.'.join(walked)} is required")
        cursor = cursor[key]
    return cursor


def _finite(raw, path: str) -> float:
    try:
        value = float(raw)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"config {path} must be a number") from exc
    if not math.isfinite(value):
        raise ValueError(f"config {path} must be finite")
    return value


@dataclass(frozen=True)
class GateSettings:
    """Thresholds for the infrared-cyclone gate. All of them come from config."""

    refusal: str
    grayscale_tolerance: float
    min_std: float
    min_symmetry: float
    min_cold_concentration: float
    cold_radius_fraction: float
    cold_tail_fraction: float
    eye_radius_fraction: float
    eyewall_outer_fraction: float
    outer_inner_fraction: float
    outer_outer_fraction: float
    min_wall_contrast: float
    radial_bins: int
    cold_value: str
    max_dropout_std_kt: float
    concentration_reference: float

    @staticmethod
    def from_config(config: dict) -> GateSettings:
        raw = _section(config, "predict", "gate")
        settings = GateSettings(
            refusal=str(raw["refusal"]).strip(),
            grayscale_tolerance=_finite(raw["grayscale_tolerance"], "predict.gate.grayscale_tolerance"),
            min_std=_finite(raw["min_std"], "predict.gate.min_std"),
            min_symmetry=_finite(raw["min_symmetry"], "predict.gate.min_symmetry"),
            min_cold_concentration=_finite(
                raw["min_cold_concentration"], "predict.gate.min_cold_concentration"
            ),
            cold_radius_fraction=_finite(
                raw["cold_radius_fraction"], "predict.gate.cold_radius_fraction"
            ),
            cold_tail_fraction=_finite(raw["cold_tail_fraction"], "predict.gate.cold_tail_fraction"),
            eye_radius_fraction=_finite(raw["eye_radius_fraction"], "predict.gate.eye_radius_fraction"),
            eyewall_outer_fraction=_finite(
                raw["eyewall_outer_fraction"], "predict.gate.eyewall_outer_fraction"
            ),
            outer_inner_fraction=_finite(raw["outer_inner_fraction"], "predict.gate.outer_inner_fraction"),
            outer_outer_fraction=_finite(raw["outer_outer_fraction"], "predict.gate.outer_outer_fraction"),
            min_wall_contrast=_finite(raw["min_wall_contrast"], "predict.gate.min_wall_contrast"),
            radial_bins=int(raw["radial_bins"]),
            cold_value=str(raw["cold_value"]).strip(),
            max_dropout_std_kt=_finite(raw["max_dropout_std_kt"], "predict.gate.max_dropout_std_kt"),
            concentration_reference=_finite(
                raw["concentration_reference"], "predict.gate.concentration_reference"
            ),
        )
        if not settings.refusal:
            raise ValueError("config predict.gate.refusal is empty")
        if settings.cold_value not in {"auto", "low", "high"}:
            raise ValueError("config predict.gate.cold_value must be auto, low, or high")
        if settings.radial_bins < 2:
            raise ValueError("config predict.gate.radial_bins must be at least 2")
        if settings.concentration_reference <= 0:
            raise ValueError("config predict.gate.concentration_reference must be positive")
        if settings.max_dropout_std_kt <= 0:
            raise ValueError("config predict.gate.max_dropout_std_kt must be positive")
        radii = (
            settings.eye_radius_fraction,
            settings.eyewall_outer_fraction,
            settings.outer_inner_fraction,
            settings.outer_outer_fraction,
        )
        if not (0 < radii[0] < radii[1] < radii[2] < radii[3] <= 1):
            raise ValueError("config predict.gate radii must increase and stay within (0, 1]")
        if not 0 < settings.cold_radius_fraction <= 1:
            raise ValueError("config predict.gate.cold_radius_fraction must be in (0, 1]")
        if not 0 < settings.cold_tail_fraction < 0.5:
            raise ValueError("config predict.gate.cold_tail_fraction must be in (0, 0.5)")
        if settings.min_std < 0:
            raise ValueError("config predict.gate.min_std must be >= 0")
        return settings


@dataclass(frozen=True)
class GateReport:
    """One frame's gate. ``score`` is 0 when the frame is refused."""

    accepted: bool
    reason: str
    score: float
    field: np.ndarray | None
    symmetry: float | None = None
    cold_concentration: float | None = None
    wall_contrast: float | None = None
    eye_contrast: float | None = None
    polarity: str | None = None

    def feature_map(self) -> dict[str, float]:
        """Scale-relative summaries. None of these are pixel counts."""
        return {
            "symmetry": 0.0 if self.symmetry is None else float(self.symmetry),
            "cold_concentration": (
                0.0 if self.cold_concentration is None else float(self.cold_concentration)
            ),
            "wall_contrast": 0.0 if self.wall_contrast is None else float(self.wall_contrast),
            "eye_contrast": 0.0 if self.eye_contrast is None else float(self.eye_contrast),
        }


class FrameGeometry:
    """Pad a frame to a square without stretching it.

    ``prepare_image`` then resizes that square to the checkpoint size.
    A square input is returned unchanged, so the resize is the only resample.
    """

    @staticmethod
    def mode(config: dict) -> str:
        mode = str(_section(config, "data", "resize")).strip()
        if mode not in {"letterbox", "stretch"}:
            raise ValueError("config data.resize must be letterbox or stretch")
        return mode

    @staticmethod
    def pad_square(image: np.ndarray, pad: str) -> np.ndarray:
        """Return a square view of one channel. ``pad`` is ``median``."""
        if pad != "median":
            raise ValueError("config data.pad must be median")
        array = np.asarray(image, dtype=np.float32)
        if array.ndim != 2:
            raise ValueError("letterbox expects one infrared channel")
        height, width = array.shape
        if height == width:
            return array
        side = max(height, width)
        finite = array[np.isfinite(array)]
        fill = float(np.median(finite)) if finite.size else 0.0
        canvas = np.full((side, side), fill, dtype=np.float32)
        top = (side - height) // 2
        left = (side - width) // 2
        canvas[top : top + height, left : left + width] = array
        return canvas


class CycloneImageGate:
    """Decide whether a frame is a plausible tropical-cyclone infrared image.

    The checks are a single greyscale channel, a cold core relative to the
    frame, and radial organization. A colour-enhanced RGB or RGBA frame is
    refused before those checks. Radii are fractions of the half-width.
    Model uncertainty is applied later by :meth:`uncertainty_reason`. A
    refusal is not a wind speed.
    """

    @staticmethod
    def uncertainty_reason(std_kt: float | None, settings: GateSettings) -> str | None:
        """Refuse when dropout spread exceeds the configured limit."""
        if std_kt is None:
            return None
        if float(std_kt) > settings.max_dropout_std_kt:
            return (
                f"model uncertainty {float(std_kt):.1f} kt exceeds the configured "
                f"limit of {settings.max_dropout_std_kt:.0f} kt"
            )
        return None

    @staticmethod
    def assess(image: np.ndarray, settings: GateSettings) -> GateReport:
        planes, channel_reason = CycloneImageGate._planes(image, settings)
        if channel_reason is not None:
            return GateReport(False, channel_reason, 0.0, None)
        field = np.add.reduce(planes, dtype=np.float64) / len(planes) if len(planes) > 1 else planes[0]
        del planes
        finite = field[np.isfinite(field)]
        if finite.size == 0:
            return GateReport(False, "the frame has no finite pixels", 0.0, None)
        spread = float(finite.std())
        del finite
        if spread < settings.min_std:
            return GateReport(
                False,
                f"the frame is too flat to be an infrared cyclone (std {spread:.4f})",
                0.0,
                field,
            )
        candidates = CycloneImageGate._candidates(field, settings)
        passing = [item for item in candidates if item[0]]
        chosen = max(passing or candidates, key=lambda item: item[1])
        accepted, score, reason, metrics, polarity = chosen
        return GateReport(
            accepted=accepted,
            reason=reason,
            score=score if accepted else 0.0,
            field=field,
            symmetry=metrics["symmetry"],
            cold_concentration=metrics["cold_concentration"],
            wall_contrast=metrics["wall_contrast"],
            eye_contrast=metrics["eye_contrast"],
            polarity=polarity,
        )

    @staticmethod
    def _planes(image: np.ndarray, settings: GateSettings) -> tuple[list[np.ndarray], str | None]:
        array = np.asarray(image)
        if array.ndim == 2:
            return [np.asarray(array, dtype=np.float64)], None
        if array.ndim != 3:
            return [], f"the array shape {array.shape} is not an infrared frame"
        if array.shape[0] <= 4 and array.shape[1] > 4 and array.shape[2] > 4:
            planes = [np.asarray(array[index], dtype=np.float64) for index in range(array.shape[0])]
        elif array.shape[-1] <= 4 and array.shape[0] > 4 and array.shape[1] > 4:
            planes = [np.asarray(array[..., index], dtype=np.float64) for index in range(array.shape[-1])]
        else:
            return [], f"the array shape {array.shape} is not an infrared frame"
        if len(planes) == 1:
            return planes, None
        if len(planes) not in (3, 4):
            return [], "the frame is not a single infrared channel"
        # Four planes are RGB plus alpha. Alpha is not a colour channel.
        colour = planes[:3]
        reason = CycloneImageGate._colour_reason(colour, settings)
        if reason is not None:
            return [], reason
        return colour, None

    @staticmethod
    def _colour_reason(planes: list[np.ndarray], settings: GateSettings) -> str | None:
        """Refuse a false-colour enhancement. Near-copies stay greyscale IR."""
        mean = np.mean(np.stack(planes, axis=0), axis=0)
        finite = mean[np.isfinite(mean)]
        if finite.size == 0:
            return "the frame has no finite pixels"
        low, high = np.percentile(finite, [5, 95])
        scale = max(float(high - low), 1e-6)
        pair_gaps = [
            float(np.mean(np.abs(planes[i] - planes[j])))
            for i in range(3)
            for j in range(i + 1, 3)
        ]
        ratio = float(np.mean(pair_gaps)) / scale
        if ratio > settings.grayscale_tolerance:
            return (
                "the frame is colour-enhanced rather than greyscale infrared "
                f"(relative channel spread {ratio:.2f})"
            )
        return None

    @staticmethod
    def _candidates(field: np.ndarray, settings: GateSettings) -> list[tuple]:
        if settings.cold_value == "low":
            signed = [(field, "low")]
        elif settings.cold_value == "high":
            signed = [(-field, "high")]
        else:
            signed = [(field, "low"), (-field, "high")]
        reports = []
        for values, polarity in signed:
            reports.append(CycloneImageGate._score_field(values, polarity, settings))
        return reports

    @staticmethod
    def _score_field(field: np.ndarray, polarity: str, settings: GateSettings) -> tuple:
        finite = np.isfinite(field)
        values = field[finite]
        low, high = np.percentile(values, [5, 95])
        scale = max(float(high - low), 1e-6)
        scaled = (field - float(np.median(values))) / scale
        height, width = scaled.shape
        yy, xx = np.ogrid[0:height, 0:width]
        half = min(height, width) / 2.0
        radius = np.hypot(yy - (height - 1) / 2.0, xx - (width - 1) / 2.0) / max(half, 1e-6)
        symmetry = CycloneImageGate._symmetry(scaled, radius, finite, settings.radial_bins)
        tail = float(np.percentile(scaled[finite], settings.cold_tail_fraction * 100.0))
        cold = finite & (scaled <= tail)
        core = radius <= settings.cold_radius_fraction
        concentration = float(cold[core].sum() / max(int(cold.sum()), 1))
        wall_mask = (radius > settings.eye_radius_fraction) & (
            radius <= settings.eyewall_outer_fraction
        )
        outer_mask = (radius > settings.outer_inner_fraction) & (
            radius <= settings.outer_outer_fraction
        )
        eye_mask = radius <= settings.eye_radius_fraction
        wall_mean = CycloneImageGate._masked_mean(scaled, wall_mask & finite)
        outer_mean = CycloneImageGate._masked_mean(scaled, outer_mask & finite)
        eye_mean = CycloneImageGate._masked_mean(scaled, eye_mask & finite)
        wall_contrast = (
            None if wall_mean is None or outer_mean is None else outer_mean - wall_mean
        )
        eye_contrast = None if eye_mean is None or wall_mean is None else eye_mean - wall_mean
        metrics = {
            "symmetry": symmetry,
            "cold_concentration": concentration,
            "wall_contrast": wall_contrast,
            "eye_contrast": eye_contrast,
        }
        failures: list[str] = []
        if symmetry is None or symmetry < settings.min_symmetry:
            shown = "missing" if symmetry is None else f"{symmetry:.2f}"
            failures.append(f"radial symmetry {shown} is below {settings.min_symmetry:.2f}")
        if concentration < settings.min_cold_concentration:
            failures.append(
                "cold-cloud concentration "
                f"{concentration:.2f} is below {settings.min_cold_concentration:.2f}"
            )
        if wall_contrast is None or wall_contrast < settings.min_wall_contrast:
            shown = "missing" if wall_contrast is None else f"{wall_contrast:.2f}"
            failures.append(f"cold-core contrast {shown} is below {settings.min_wall_contrast:.2f}")
        score = CycloneImageGate._score(symmetry, concentration, wall_contrast, settings)
        if failures:
            reason = "; ".join(failures) + f" ({polarity} values treated as cold)"
            return False, score, reason, metrics, polarity
        reason = (
            "cold cloud is radially organized "
            f"({polarity} values treated as cold)"
        )
        return True, score, reason, metrics, polarity

    @staticmethod
    def _symmetry(scaled, radius, finite, radial_bins: int) -> float | None:
        inside = finite & (radius <= 1)
        if int(inside.sum()) < 8:
            return None
        edges = np.linspace(0.0, 1.0, int(radial_bins) + 1)
        residual = np.zeros(scaled.shape, dtype=np.float64)
        for index in range(int(radial_bins)):
            mask = inside & (radius >= edges[index]) & (radius < edges[index + 1])
            if int(mask.sum()) == 0:
                continue
            residual[mask] = scaled[mask] - float(scaled[mask].mean())
        variance = float(scaled[inside].var())
        if variance <= 1e-8:
            return 1.0
        return float(1.0 - residual[inside].var() / variance)

    @staticmethod
    def _masked_mean(scaled, mask) -> float | None:
        if int(mask.sum()) == 0:
            return None
        return float(scaled[mask].mean())

    @staticmethod
    def _score(symmetry, concentration, wall_contrast, settings: GateSettings) -> float:
        if symmetry is None or wall_contrast is None:
            return 0.0
        return float(
            np.clip(
                min(
                    1.0,
                    max(float(symmetry), 0.0),
                    max(float(wall_contrast), 0.0),
                    max(float(concentration), 0.0) / settings.concentration_reference,
                ),
                0.0,
                1.0,
            )
        )


