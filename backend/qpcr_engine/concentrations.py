"""Read explicit molar doses and keep dose-specific controls separate."""
from __future__ import annotations

import json
import math
import re
from typing import Any

_DOSE = re.compile(r"(?<![a-z0-9.])(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*(pM|nM|[uµμ]M|mM|M)(?![a-z0-9])", re.I)
_SCALE = {"pm": .001, "nm": 1., "um": 1000., "µm": 1000., "μm": 1000., "mm": 1_000_000., "m": 1_000_000_000.}


def infer_concentration(text: str) -> float | None:
    values = {float(f"{float(m[1]) * _SCALE[m[2].lower()]:.12g}") for m in _DOSE.finditer(text)}
    return next(iter(values)) if len(values) == 1 and all(math.isfinite(v) and v >= 0 for v in values) else None


def has_concentration(text: str) -> bool:
    return bool(_DOSE.search(text))


def concentration_of(sample: str, metadata: dict[str, Any] | None = None) -> float | None:
    metadata = metadata or {}
    if "concentration_nm" in metadata:
        value = metadata["concentration_nm"]
        if value is None:
            return None
        if not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
            raise ValueError(f"Enter a finite, non-negative concentration in nM for {sample}.")
        return float(f"{value:.12g}")
    return infer_concentration(sample)


def concentration_label(value: float) -> str:
    return f"{value:g} nM"


def with_concentration(label: str, value: float | None) -> str:
    if value is None or infer_concentration(label) == value or label.endswith(f" · {concentration_label(value)}"):
        return label
    # Explicit corrections to the concentration field also correct a dose in its display label.
    if len(list(_DOSE.finditer(label))) == 1:
        return _DOSE.sub(concentration_label(value), label, count=1)
    return f"{label} · {concentration_label(value)}"


def baseline_partitions(samples: list[str], baselines: list[str], metadata: dict[str, dict[str, Any]] | None):
    doses = {s: concentration_of(s, (metadata or {}).get(s)) for s in samples}
    explicit = any(has_concentration(s) or has_concentration(str((metadata or {}).get(s, {}).get('condition', ''))) for s in samples)
    if not any(value is not None for value in doses.values()) and not explicit:
        return doses, {None: baselines}
    missing = [s for s, value in doses.items() if value is None]
    if missing:
        raise ValueError("Concentrations are recorded for part of this run. Set the concentration (nM) for "
                         + ", ".join(missing) + " in Samples & design, or exclude those samples. Controls must match each sample's concentration.")
    groups = {value: [s for s in baselines if doses[s] == value] for value in sorted(set(doses.values()))}
    unmatched = [concentration_label(value) for value, controls in groups.items() if not controls]
    if unmatched:
        raise ValueError("Select controls at " + ", ".join(unmatched)
                         + ". Samples are compared only with controls at the same concentration; different doses cannot share one pooled control.")
    return doses, groups


def saved_annotation(result: dict[str, Any], sample: str) -> dict[str, Any]:
    """What a saved result says about one of its samples; earlier versions kept it by sample name only."""
    annotations = result.get("sample_instances") or result.get("sample_metadata") or {}
    key = json.dumps([result.get("run_id", ""), sample], ensure_ascii=False, separators=(',', ':'))
    return annotations.get(key) or annotations.get(sample) or {}


def requires_concentration_review(result: dict[str, Any] | None) -> bool:
    """Flag older shared-baseline results without rewriting any saved calculation."""
    if not result or result.get("baseline_matching") in ("concentration", "condition"):
        return False
    def dose(sample):
        return concentration_of(sample, saved_annotation(result, sample))
    values = [dose(row["sample"]) for row in result.get("samples", [])]
    if not any(value is not None for value in values):
        return any(has_concentration(row['sample']) for row in result.get('samples', []))
    baselines = result.get("effective_baseline_samples") or result.get("baseline_samples") or ([result["baseline_sample"]] if result.get("baseline_sample") else [])
    controls = {dose(sample) for sample in baselines}
    return any(value is None or controls != {value} for value in values)
