"""Biological-sample inference; technical wells never enter tests as replicates."""
from __future__ import annotations

from statistics import mean, stdev
from typing import Any

import scipy

from .normality import normality
from .sample_metadata import infer_sample_metadata
from .significance import METHODS, NO_TEST, PAIRED, WELCH, Culture, paired_test, welch_test

_TESTS = {WELCH: welch_test, PAIRED: paired_test}
DESCRIPTIVE_REASON = "No significance test was chosen for this experiment."
# With the text of results that were saved by earlier versions.
# Marks a warning that is about the differences of a paired test.
BETWEEN_PAIRS = "differences between the pairs"
NO_TEST_REASONS = (DESCRIPTIVE_REASON, "Descriptive mode: confirm the study design before choosing inference.")


def holm(p_values: list[float]) -> list[float]:
    order = sorted(range(len(p_values)), key=p_values.__getitem__)
    adjusted = [1.0] * len(p_values)
    running = 0.0
    for rank, index in enumerate(order):
        running = max(running, (len(p_values) - rank) * p_values[index])
        adjusted[index] = min(1.0, running)
    return adjusted


def _corrected(comparisons: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Holm over the comparisons that were tested. One that could not be tested gave no p-value, so there is nothing to correct for."""
    adjusted = iter(holm([c["p_value"] for c in comparisons if c["status"] == "tested"]))
    return [{**c, "adjusted_p_value": next(adjusted)} if c["status"] == "tested" else c for c in comparisons]


def correct_together(results: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The results of the genes that were calculated together, with one correction over all their tests."""
    corrected = iter(_corrected([c for r in results for c in r["statistics"]["comparisons"]]))
    count = sum(r["statistics"]["tested_comparison_count"] for r in results)
    return [{**r, "statistics": {**r["statistics"], "corrected_comparison_count": count,
                                 "comparisons": [next(corrected) for _ in r["statistics"]["comparisons"]]}} for r in results]


def _cultures(rows: list[dict[str, Any]], metadata: dict[str, dict[str, Any]] | None) -> list[Culture]:
    """The cultures with a ΔCt; without annotations the replicate number comes from the name."""
    def annotation(sample: str) -> dict[str, Any]:
        return (metadata or {}).get(sample) or infer_sample_metadata(sample)
    return [Culture(row["sample"], row["delta_ct"], annotation(row["sample"]).get("replicate") or "", annotation(row["sample"]).get("biological_unit_id") or "")
            for row in rows if row["delta_ct"] is not None]


def _normality_warnings(groups: list[dict[str, Any]], comparisons: list[dict[str, Any]], method: str) -> list[str]:
    """A paired test assumes normal differences between partners; Welch's test assumes normal conditions."""
    checked = [(f"{c['condition']}, {BETWEEN_PAIRS}", c["difference_normality"], len(c["pairs"])) for c in comparisons if "difference_normality" in c] \
        if method == PAIRED else [(g["condition"], g["normality"], g["n"]) for g in groups]
    found = []
    for name, assessed, n in checked:
        if assessed["p_value"] is not None and assessed["p_value"] < 0.05:
            found.append(f"{name}: Shapiro–Wilk indicates departure from normality. Look at the values before you rely on the t-test.")
        if n < 3:
            found.append(f"{name}: fewer than three complete {'pairs' if method == PAIRED else 'cultures'}; normality cannot be assessed and a test is exploratory.")
    return found


def summarize_groups(rows: list[dict[str, Any]], assignments: dict[str, str], baselines: list[str],
                     threshold: float, method: str, family: str, *, chosen_controls: list[str] | None = None,
                     own_controls: bool = False, sample_metadata: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    """Summaries and tests per condition.

    baselines define 1×; chosen_controls also names controls that could not (a failed control is still no treatment).
    With own_controls, a condition that is its own control stays one when a replicate is left out of its average.
    sample_metadata says which replicate, and which biological unit, every culture is.
    """
    if method not in METHODS:
        raise ValueError("Choose Welch’s t-test, the paired t-test or no test.")
    groups: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        label = assignments.get(row["sample"], "").strip()
        if label:
            groups.setdefault(label, []).append(row)
    baseline_set, control_set = set(baselines), {*baselines, *(chosen_controls or [])}

    def is_control_condition(members: list[dict[str, Any]]) -> bool:
        names = {r["sample"] for r in members}
        return names <= control_set or own_controls and bool(names & control_set & set(members[0].get("baseline_samples", baselines)))
    # Controls are a distinct group; mixed control/treatment labels are ambiguous.
    for label, members in groups.items():
        if any(r["sample"] in control_set for r in members) and not is_control_condition(members):
            raise ValueError(f"Condition '{label}' mixes control and treated samples. Give the controls their own condition.")
    by_sample = {r["sample"]: r for r in rows}
    separate_controls = len({tuple(sorted(r.get("baseline_samples", baselines))) for r in rows}) > 1
    all_controls = [r["delta_ct"] for r in rows if r["sample"] in baseline_set and r["delta_ct"] is not None]
    summaries = []
    comparisons = []
    for label, members in groups.items():
        group_baseline = members[0].get("baseline_samples", baselines)
        if any(set(r.get("baseline_samples", baselines)) != set(group_baseline) for r in members):
            raise ValueError(f"Condition '{label}' mixes samples with different controls. Keep them in separate conditions.")
        controls = [by_sample[s]["delta_ct"] for s in group_baseline if by_sample[s]["delta_ct"] is not None]
        valid = [r for r in members if r["delta_ct"] is not None]
        values = [r["delta_ct"] for r in valid]
        folds = [r["fold_change"] for r in valid if r["fold_change"] is not None]
        is_baseline = is_control_condition(members)
        summaries.append({"condition": label, "samples": [r["sample"] for r in members],
                          "n": len(valid), "incomplete_n": len(members)-len(valid),
                          "fold_change_mean": mean(folds) if folds else None,
                          "fold_change_sd": stdev(folds) if len(folds)>1 else None,
                          "delta_ct_values": values, "normality": normality(values),
                          "is_baseline": is_baseline, "baseline_samples": group_baseline,
                          "above_threshold": bool(folds and mean(folds)>=threshold) if not is_baseline else None,
                          "replicates_above_threshold": sum(v>=threshold for v in folds) if not is_baseline else None})
        if is_baseline:
            continue
        comparison: dict[str, Any] = {"condition": label, "n": len(values), "control_n": len(controls),
                                      "baseline_samples": group_baseline, "concentration_nm": members[0].get("concentration_nm"),
                                      "status": "not_tested", "p_value": None, "adjusted_p_value": None,
                                      "reason": DESCRIPTIVE_REASON}
        problem = members[0].get("comparison_problem")
        if problem:
            comparison["reason"] = problem
        elif method != NO_TEST:
            comparison.update(_TESTS[method](_cultures(valid, sample_metadata), _cultures([by_sample[s] for s in group_baseline], sample_metadata)))
        comparisons.append(comparison)
    comparisons = _corrected(comparisons)
    tested = sum(c["status"] == "tested" for c in comparisons)
    return {"method": method, "software": f"SciPy {scipy.__version__}", "alpha": 0.05,
            "adjustment": "Holm", "family": family,
            "planned_comparison_count": len(comparisons), "tested_comparison_count": tested,
            # How many tests the correction covers; calculating several genes together makes it one correction for all of them.
            "corrected_comparison_count": tested,
            "control_normality": {"status": "not_assessable", "p_value": None, "reason": "The controls of different comparisons are checked separately, never pooled; see each control above."} if separate_controls else normality(all_controls),
            "groups": summaries, "comparisons": comparisons,
            "warnings": _normality_warnings(summaries, comparisons, method) + ["The qPCR wells of a culture are averaged first and never counted as separate replicates.",
                         "Confidence intervals are individual 95% intervals on Delta Ct differences, not simultaneous intervals.",
                         "Fold-change threshold crossing and statistical evidence are separate assessments."]}
