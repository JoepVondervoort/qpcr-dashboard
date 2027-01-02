"""Cell line and confluency set conditions apart: cultures of two cell lines are never one condition unnoticed.

A cell line or confluency that is filled in beside the name becomes part of the condition's name
(frontend: contextNames.ts). Comparing across cell lines is allowed, and reported.
"""
from __future__ import annotations

import re
from collections import defaultdict
from typing import Any, Iterable

from .concentrations import misread_doses, requires_concentration_review, saved_annotation

Metadata = dict[str, Any]
SEPARATOR = " · "
FACTORS = {"cell_line": "cell line", "confluency": "confluency"}
# The first method version that reads "0,5 nM" as 0.5 nM.
DOSE_COMMAS_SINCE = [3, 7]
_PERCENT = re.compile(r"^(\d+(?:\.\d+)?)\s*(?:%|$)", re.ASCII)
_NAMED_LINE = re.compile(r"(?:^|[ _-])(HDFn|HeLa|AF22)(?=$|[ _-])", re.I)
_NAMED_CONFLUENCY = re.compile(r"confluen(?:cy|ce)[ _-]*(\d+(?:\.\d+)?)\s*%", re.I | re.ASCII)


def _says(label: str, word: str) -> bool:
    """Whether the label already says this word, also when it is written with other spaces, dashes or capitals."""
    letters = r"[\s_-]*".join(re.escape(character) for character in re.sub(r"[\s_-]+", "", word))
    return bool(letters) and bool(re.search(rf"(?<![^\W_]){letters}(?![^\W_])", label, re.I))


def _says_confluency(label: str, number: str) -> bool:
    """Only a number beside the word counts: the 80 in "confluent p21 80 nM" is a dose."""
    value = rf"(?<![\d.]){re.escape(number)}\s*%?"
    return bool(re.search(rf"{value}[\s_-]*confluen|confluen[a-z]*[\s_-]*{value}(?![\d.]|\s*[a-z])", label, re.I))


def _confluency_part(value: str, label: str) -> str:
    percent = _PERCENT.match(value)
    if not percent:
        return "" if _says(label, value) else value
    number = f"{float(percent[1]):g}"
    return "" if _says_confluency(label, number) else f"{number}% confluency"


def with_context(label: str, metadata: Metadata) -> str:
    """"p21" of HeLa is "HeLa · p21"."""
    line, density = ((metadata.get(factor) or "").strip() for factor in FACTORS)
    parts = [line if line and not _says(label, line) else "", _confluency_part(density, label) if density else "", label]
    return SEPARATOR.join(part for part in parts if part)


def _value(metadata: Metadata, factor: str) -> str:
    """As filled in, or as read from the name when nothing was filled in (frontend: sampleFactors)."""
    if metadata.get(factor) is not None:
        return metadata[factor].strip()
    label = f"{metadata.get('condition', '')} {metadata.get('series', '')}"
    if factor == "cell_line":
        found = _NAMED_LINE.search(label)
        return found[1] if found else ""
    found = _NAMED_CONFLUENCY.search(label)
    return f"{float(found[1]):g}%" if found else ""


def _values(samples: Iterable[str], metadata: dict[str, Metadata], factor: str) -> list[str]:
    return sorted({value for s in samples if (value := _value(metadata.get(s, {}), factor))})


def pooled(label: str, samples: Iterable[str], metadata: dict[str, Metadata]) -> bool:
    """Whether these cultures would be different conditions by their cell line or confluency."""
    return len({with_context(label, metadata.get(s, {})) for s in samples}) > 1


def pooling_warning(condition: str, samples: list[str], metadata: dict[str, Metadata]) -> str | None:
    if not pooled(condition, samples, metadata):
        return None
    for factor, name in FACTORS.items():
        values = _values(samples, metadata, factor)
        if len(values) > 1:
            return f"{condition} puts cultures of {' and '.join(values)} together. Give each {name} its own condition."
    return f"{condition} puts cultures with and without a recorded cell line or confluency together. Fill it in for all of them."


def comparison_warnings(condition: str, own: list[str], control: str, controls: list[str], metadata: dict[str, Metadata]) -> list[str]:
    """What nobody filled in does not count as different."""
    found = []
    for factor, name in FACTORS.items():
        mine, theirs = _values(own, metadata, factor), _values(controls, metadata, factor)
        if mine and theirs and mine != theirs:
            found.append(f"{condition} ({', '.join(mine)}) is compared with {control} ({', '.join(theirs)}), another {name}.")
    return found


def check_shared_controls(controls: list[str], metadata: dict[str, Metadata]) -> None:
    """One control for the whole run cannot be a mixture of cell lines."""
    for factor, name in FACTORS.items():
        values = _recorded(controls, metadata, factor)
        if len(values) > 1:
            raise ValueError(f"The control samples come from {' and '.join(values)}. Choose a control of the same {name} for each condition in Choose comparisons.")


def _recorded(samples: Iterable[str], metadata: dict[str, Metadata], factor: str) -> list[str]:
    return sorted({value for s in samples if (value := (metadata.get(s, {}).get(factor) or "").strip())})


def requires_context_review(result: dict[str, Any] | None) -> bool:
    """Flag saved results that put cell lines or confluencies together, without rewriting any saved calculation."""
    if not result:
        return False
    groups = result.get("sample_groups") or {}
    names = [row["sample"] for row in result.get("samples", [])]
    metadata = {name: saved_annotation(result, name) for name in names}
    members: dict[str, list[str]] = defaultdict(list)
    for name in names:
        if label := groups.get(name, "").strip():
            members[label].append(name)
    if any(pooled(label, own, metadata) for label, own in members.items()):
        return True
    controls = result.get("effective_baseline_samples") or result.get("baseline_samples") or []
    return result.get("baseline_matching") != "condition" and any(len(_recorded(controls, metadata, factor)) > 1 for factor in FACTORS)


def requires_dose_review(result: dict[str, Any] | None) -> bool:
    """Flag results from before method 3.7 with a dose that may have been misread because of its comma."""
    version = [int(part) for part in str((result or {}).get("method_version") or "0").split(".") if part.isdigit()]
    return version < DOSE_COMMAS_SINCE and any(
        misread_doses(row["sample"], row.get("concentration_nm", saved_annotation(result or {}, row["sample"]).get("concentration_nm")))
        for row in (result or {}).get("samples", []))


def requires_review(result: dict[str, Any] | None) -> bool:
    """Calculated by an earlier version in a way that is not used any more."""
    return any(found(result) for found in REVIEWS.values())


def mark_for_review(result: dict[str, Any] | None) -> dict[str, Any] | None:
    return {**result, **{flag: True for flag, found in REVIEWS.items() if found(result)}} if result else result


REVIEWS = {"requires_concentration_review": requires_concentration_review, "requires_context_review": requires_context_review,
           "requires_dose_review": requires_dose_review}
