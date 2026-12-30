"""P-values wait until the scientist has confirmed what one replicate is; fold changes do not.

A test is always calculated along with the fold changes and saved. What is still open is decided when a result is
shown, so confirming takes one click and no new calculation, and changing the split takes the p-values away again.
"""
from __future__ import annotations

from typing import Any, NamedTuple

from .carry_over import Wells, sample_wells
from .significance import NO_TEST, method_for
from .statistics import BETWEEN_PAIRS, NO_TEST_REASONS

Result = dict[str, Any]


class Reading(NamedTuple):
    """How the plate is read now, and what the scientist said about it."""
    design: dict[str, Any]
    splits: list[dict[str, Any]]
    # The wells of each culture, per run.
    wells: dict[str, Wells]


def reading_of(design: dict[str, Any], splits: list[dict[str, Any]], records: list[dict[str, Any]]) -> Reading:
    return Reading(design, splits, {run: sample_wells(records, run) for run in {r.get("run_id", "") for r in records}})


_DEPENDS_ON_THE_TEST = ("delta_ct_ci", "statistic", "df", "difference_normality")


def _unconfirmed_split(splits: list[dict[str, Any]]) -> str:
    split = splits[0]
    wells = split["wells_per_culture"]
    others = f" and {len(splits) - 1} other {'sample' if len(splits) == 2 else 'samples'}" if len(splits) > 1 else ""
    return (f"Check the replicates first: the wells of {split['sample']}{others} are read as separate cultures "
            f"({split['cultures']} cultures × {wells} qPCR {'well' if wells == 1 else 'wells'}). The number of cultures sets n, and so the p-value.")


def _other_cultures(result: Result, wells: Wells) -> bool:
    """Whether a compared culture held other wells when this was calculated. Another name for the same wells is no change."""
    before, now = result.get("sample_wells") or {}, {frozenset(own) for own in wells.values()}
    compared = {name for group in result["statistics"].get("groups", []) for name in group["samples"]}
    return any(frozenset(before[name]) not in now for name in compared if name in before)


def waiting_reason(result: Result, reading: Reading) -> str | None:
    """What the scientist still has to confirm before the p-values of this result mean anything."""
    design, splits, wells = reading
    method = (result.get("statistics") or {}).get("method")
    chosen, confirmed = design.get("design_type", "unknown"), bool(design.get("confirmed"))
    if method is None or method == NO_TEST == method_for(chosen) and confirmed:
        return None
    assumed = [s for s in splits if s["run_id"] == result.get("run_id") and not s["confirmed"]]
    if assumed:
        return _unconfirmed_split(assumed)
    if not confirmed or chosen == "unknown":
        return "Confirm first that the replicates are separate cultures, and what replicate 1 shares across conditions. That decides which test fits."
    if method_for(chosen) != method:
        return "This was calculated before the current answer about the replicates, which leads to another test. Calculate again."
    if _other_cultures(result, wells.get(result.get("run_id", ""), {})):
        return "The wells of the cultures changed after this was calculated, so its p-values are about other replicates. Calculate again."
    return None


def _withheld(comparison: dict[str, Any], reason: str) -> dict[str, Any]:
    if comparison.get("status") != "tested" and comparison.get("reason") not in NO_TEST_REASONS:
        return comparison
    kept = {key: value for key, value in comparison.items() if key not in _DEPENDS_ON_THE_TEST}
    return {**kept, "status": "waiting", "p_value": None, "adjusted_p_value": None, "reason": reason}


def with_open_questions(result: Result, reading: Reading) -> Result:
    """The result as it may be shown now; the saved one is not changed."""
    reason = waiting_reason(result, reading) if result else None
    if reason is None:
        return result
    statistics = result["statistics"]
    return {**result, "statistics": {**statistics, "waiting": reason, "comparisons": [_withheld(c, reason) for c in statistics["comparisons"]],
                                     "warnings": [w for w in statistics.get("warnings", []) if BETWEEN_PAIRS not in w]}}
