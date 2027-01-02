"""Read explicit molar doses and keep dose-specific controls separate."""
from __future__ import annotations

import json
import math
import re
from decimal import Decimal
from typing import Any, NamedTuple

from .comma_numbers import comma_readings

# A number and a molar unit. Numbers joined by commas are taken together, also right behind a letter or a point
# ("p21,50 nM", "no.2,50 nM"): what the comma means is decided in comma_numbers.
_DOSE = re.compile(r"(?<!\d,)(?<!\d,-)(?:(?<![a-z0-9.])|(?<=[a-z.])(?=\d+(?:\.\d+)?,-?\d))"
                   r"(-?\d+(?:\.\d+)?(?:,-?\d+(?:\.\d+)?)*(?:e[+-]?\d+)?)\s*(pM|nM|[uµμ]M|mM|M)(?![a-z0-9])", re.I)
_SCALE = {"pm": .001, "nm": 1., "um": 1000., "µm": 1000., "μm": 1000., "mm": 1_000_000., "m": 1_000_000_000.}
_ADDED_DOSE = re.compile(r" ?· (\d+(?:\.\d+)?(?:e[+-]?\d+)?) nM(?= · |$)")


class _Readings(NamedTuple):
    """What a dose in a name means in nM, or None for `clear` when it can be one of `options`. `last` is the number after its last comma."""
    clear: float | None
    options: tuple[float, ...] = ()
    last: float | None = None


def _readings(match: re.Match[str]) -> _Readings:
    number, scale = match[1], _SCALE[match[2].lower()]

    def nm(value: float) -> float:
        return float(f"{value * scale:.12g}")

    if "," not in number:
        return _Readings(nm(float(number)))
    found = comma_readings(number, match.string[:match.start()])
    return _Readings(None if found.clear is None else nm(found.clear), tuple(map(nm, found.options)), nm(found.alone))


def infer_concentration(text: str) -> float | None:
    values = {_readings(m).clear for m in _DOSE.finditer(text)}
    value = next(iter(values)) if len(values) == 1 else None
    return value if value is not None and math.isfinite(value) and value >= 0 else None


def has_concentration(text: str) -> bool:
    return bool(_DOSE.search(text))


def unclear_concentration(text: str) -> str | None:
    """The first dose whose comma can mean several things, with what it can be: “2,50 nM” … (2.5 nM or 50 nM)."""
    for match in _DOSE.finditer(text):
        clear, options, _ = _readings(match)
        if clear is None:
            named = f" ({' or '.join(map(concentration_label, options))})" if len(options) > 1 else ""
            return f"“{match[0]}” can be read in more than one way{named}"
    return None


def misread_doses(text: str, dose: float | None) -> dict[str, str]:
    """The doses in a name that versions before 0.2.4 read as this dose because of their comma ("0,5 nM" as 5 nM), with what else they can mean."""
    found = {}
    for match in _DOSE.finditer(text):
        clear, options, last = _readings(match)
        if last is not None and last == dose != clear:
            others = " or ".join(concentration_label(value) for value in (options if clear is None else (clear,)) if value != dose)
            found[match[0]] = f"“{match[0]}” is saved as {concentration_label(last)}{f', but can mean {others}' if others else ''}. Check the concentration."
    return found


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
    """Every digit and no exponent, as the frontend writes it: 1500000 nM."""
    return f"{format(Decimal(repr(float(value))).normalize(), 'f')} nM"


def with_concentration(label: str, value: float | None) -> str:
    if value is None or infer_concentration(label) == value or label.endswith(f" · {concentration_label(value)}"):
        return label
    found = list(_DOSE.finditer(label))
    if any("," in match[1] for match in found):
        # A name with a comma stays as it was typed: rewriting it could give two conditions the same name.
        if any(float(added) == value for added in _ADDED_DOSE.findall(label)):
            return label
        name = _ADDED_DOSE.sub("", label)
        doses = [_readings(match) for match in _DOSE.finditer(name)]
        said = infer_concentration(name) == value or len(doses) == 1 and doses[0].clear is None and doses[0].last == value
        return name if said else f"{name} · {concentration_label(value)}"
    # Explicit corrections to the concentration field also correct a dose in its display label.
    if len(found) == 1:
        return _DOSE.sub(concentration_label(value), label, count=1)
    return f"{label} · {concentration_label(value)}"


def split_added_dose(label: str) -> tuple[str, str]:
    """The name and the dose that with_concentration put behind it: "LNP4_24h", " · 50 nM"."""
    added = re.search(r" · \d+(?:\.\d+)?(?:e[+-]?\d+)? nM$", label)
    return (label[:added.start()], added[0]) if added else (label, "")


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
