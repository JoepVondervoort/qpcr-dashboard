"""Saved results that an earlier version calculated in a way that is not used any more."""
from __future__ import annotations

from typing import Any

from .concentrations import has_concentration, misread_doses, requires_concentration_review, saved_annotation
from .contexts import requires_context_review
from .sample_metadata import condition_of, misread_times

# The first method versions that read "0,5 nM" as 0.5 nM, and "0,5 h" as half an hour.
DOSE_COMMAS_SINCE, TIME_COMMAS_SINCE = [3, 7], [3, 8]


def _before(result: dict[str, Any], version: list[int]) -> bool:
    return [int(part) for part in str(result.get("method_version") or "0").split(".") if part.isdigit()] < version


def requires_dose_review(result: dict[str, Any] | None) -> bool:
    """Flag results from before method 3.7 with a dose that may have been misread because of its comma."""
    if not result or not _before(result, DOSE_COMMAS_SINCE):
        return False

    def misread(row: dict[str, Any]) -> bool:
        sample, annotation = row["sample"], saved_annotation(result, row["sample"])
        # A renamed sample has its dose in the condition only.
        text = sample if has_concentration(sample) else annotation.get("condition") or ""
        return bool(misread_doses(text, row.get("concentration_nm", annotation.get("concentration_nm"))))

    return any(misread(row) for row in result.get("samples", []))


def requires_time_review(result: dict[str, Any] | None) -> bool:
    """Flag results from before method 3.8 with a time point that may have been misread because of its comma."""
    if not result or not _before(result, TIME_COMMAS_SINCE):
        return False
    annotations = {row["sample"]: saved_annotation(result, row["sample"]) for row in result.get("samples", [])}
    return any(misread_times(text, m.get("timepoint"), m.get("time_unit") or "day")
               for sample, m in annotations.items() for text in (condition_of(sample), m.get("condition") or ""))


REVIEWS = {"requires_concentration_review": requires_concentration_review, "requires_context_review": requires_context_review,
           "requires_dose_review": requires_dose_review, "requires_time_review": requires_time_review}


def requires_review(result: dict[str, Any] | None) -> bool:
    return any(found(result) for found in REVIEWS.values())


def mark_for_review(result: dict[str, Any] | None) -> dict[str, Any] | None:
    return {**result, **{flag: True for flag, found in REVIEWS.items() if found(result)}} if result else result
