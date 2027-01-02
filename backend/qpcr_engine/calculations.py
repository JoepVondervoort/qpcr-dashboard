from __future__ import annotations

from collections import defaultdict
from statistics import mean, stdev
import math

from .comparisons import FAMILIES, all_controls, comparison_notes, plan_comparisons, resolve_all
from .concentrations import with_concentration
from .statistics import summarize_groups
from .sample_roles import is_technical_control
from .review import measurement_id
from typing import Any


def _mean(values: list[float]) -> float | None:
    return float(mean(values)) if values else None


def _sd(values: list[float]) -> float | None:
    if not values:
        return None
    return float(stdev(values)) if len(values) > 1 else None


def _well_counts(records: list[dict[str, Any]], excluded_wells: dict[str, str]) -> dict[tuple[str, str], dict[str, int]]:
    """Detected versus eligible wells per sample and assay; undetermined wells count as eligible."""
    counts: dict[tuple[str, str], dict[str, int]] = defaultdict(lambda: {"detected": 0, "total": 0})
    for record in records:
        if record.get("omit", False) or measurement_id(record) in excluded_wells:
            continue
        key = (str(record["sample"]), str(record["assay"]))
        detected = record.get("ct") is not None and math.isfinite(float(record["ct"])) and str(record.get("status", "detected")).lower() == "detected"
        counts[key] = {"detected": counts[key]["detected"] + detected, "total": counts[key]["total"] + 1}
    return counts


def _excluded_genes(records: list[dict[str, Any]], excluded_wells: dict[str, str], assays: list[str]) -> dict[str, list[str]]:
    """Per sample the genes without any well left because the scientist excluded wells; an omission by the instrument alone is no such choice."""
    wells: dict[tuple[str, str], list[tuple[bool, bool]]] = defaultdict(list)
    for record in records:
        excluded = measurement_id(record) in excluded_wells
        wells[(str(record["sample"]), str(record["assay"]))].append((excluded, excluded or bool(record.get("omit", False))))
    gone = {key for key, found in wells.items() if any(excluded for excluded, _ in found) and all(out for _, out in found)}
    return {sample: [assay for assay in assays if (sample, assay) in gone] for sample in {sample for sample, _ in gone}}


def _detection_notes(samples: list[str], target: str, references: list[str], counts: dict[tuple[str, str], dict[str, int]]) -> list[dict[str, Any]]:
    """Samples whose mean rests on only some of their technical wells."""
    notes = []
    for sample in samples:
        for assay, role in [(target, "target"), *((reference, "reference") for reference in references)]:
            wells = counts.get((sample, assay), {"detected": 0, "total": 0})
            if 0 < wells["detected"] < wells["total"]:
                notes.append({"sample": sample, "assay": assay, "role": role, **wells})
    return notes


def summarize_results(
    raw_records: list[dict[str, Any]],
    target_assay: str,
    reference_assays: list[str],
    baseline_sample: str = "",
    run_id: str | None = None,
    *, baseline_samples: list[str] | None = None,
    sample_groups: dict[str, str] | None = None,
    hit_threshold: float = 1.5,
    statistics_method: str = "descriptive",
    excluded_samples: list[str] | None = None,
    technical_control_samples: list[str] | None = None,
    excluded_measurements: dict[str, str] | None = None,
    sample_metadata: dict[str, dict[str, Any]] | None = None,
    comparison_controls: dict[str, list[str]] | None = None,
) -> dict[str, Any]:
    if not target_assay:
        raise ValueError("Select a target gene.")
    if not reference_assays:
        raise ValueError("Select at least one reference gene.")
    if target_assay in reference_assays:
        raise ValueError("The target gene cannot also be a reference gene.")
    baselines = all_controls(comparison_controls) if comparison_controls else list(dict.fromkeys(baseline_samples or ([baseline_sample] if baseline_sample else [])))
    if not baselines:
        raise ValueError("Select at least one control sample.")
    if not math.isfinite(hit_threshold) or hit_threshold <= 0:
        raise ValueError("The hit threshold must be finite and positive.")
    if len(set(reference_assays)) != len(reference_assays):
        raise ValueError("Each reference gene can be selected only once.")
    excluded = set(excluded_samples or [])
    if excluded.intersection(baselines):
        raise ValueError("A control sample cannot also be excluded.")

    available_runs = {str(record.get("run_id")) for record in raw_records if record.get("run_id")}
    if run_id is None:
        if len(available_runs) > 1:
            raise ValueError("Select one run; measurements from separate runs are not combined.")
        run_id = next(iter(available_runs), None)
    elif available_runs and run_id not in available_runs:
        raise ValueError("The selected run has no imported measurements.")

    run_sample_names = {str(r.get("sample")) for r in raw_records if run_id is None or r.get("run_id") == run_id}
    technical = set(technical_control_samples) if technical_control_samples is not None else {s for s in run_sample_names if is_technical_control(s)}
    if technical.intersection(baselines):
        raise ValueError("A technical control (no template) cannot be the control of a comparison. If the label was read wrongly, change its role under Check samples.")
    unknown = (set(baselines) | set(sample_groups or {}) | excluded | technical) - run_sample_names
    if unknown:
        raise ValueError(f"Unknown sample assignments in the selected run: {', '.join(sorted(unknown))}.")
    run_records = [
        record
        for record in raw_records
        if (run_id is None or record.get("run_id") == run_id) and record.get("sample") not in (excluded | technical)
    ]
    assays = sorted(
        {
            str(record["assay"])
            for record in run_records
            if record.get("assay") and record.get("assay") != "Unassigned assay"
        }
    )
    if target_assay not in assays:
        raise ValueError(f"Target gene '{target_assay}' is not present in this run.")
    missing_references = [assay for assay in reference_assays if assay not in assays]
    if missing_references:
        raise ValueError(
            f"Reference gene(s) not present in this run: {', '.join(missing_references)}."
        )

    excluded_wells = excluded_measurements or {}
    known_measurements = {measurement_id(r) for r in raw_records}
    if set(excluded_wells) - known_measurements or any(not reason.strip() for reason in excluded_wells.values()):
        raise ValueError("Well exclusions require a valid measurement identity and a reason.")
    grouped: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    all_samples = sorted(
        {
            str(record["sample"])
            for record in run_records
            if record.get("sample") and record.get("sample") != "Unassigned sample"
        }
    )
    for record in run_records:
        if record.get("ct") is not None and math.isfinite(float(record["ct"])) and not record.get("omit", False) and measurement_id(record) not in excluded_wells:
            grouped[(str(record["sample"]), str(record["assay"]))].append(record)
    counts = _well_counts(run_records, excluded_wells)

    def assay_values(sample: str, assay: str) -> list[float]:
        return [
            float(record["ct"])
            for record in grouped.get((sample, assay), [])
            if str(record.get("status", "detected")).lower() == "detected"
        ]

    def sample_steps(sample: str) -> dict[str, Any]:
        target_values = assay_values(sample, target_assay)
        reference_values = {
            assay: assay_values(sample, assay) for assay in reference_assays
        }
        reference_means = {
            assay: _mean(values)
            for assay, values in reference_values.items()
        }
        present_reference_means = [
            value for value in reference_means.values() if value is not None
        ]
        target_mean = _mean(target_values)
        # Averaging reference Ct means is equivalent to the geometric mean of
        # reference quantities, unlike taking a geometric mean of Ct numbers.
        reference_ct_mean = _mean(present_reference_means) if len(present_reference_means) == len(reference_assays) else None
        delta_ct = (
            target_mean - reference_ct_mean
            if target_mean is not None and reference_ct_mean is not None
            else None
        )
        return {
            "target_wells": counts.get((sample, target_assay), {"detected": 0, "total": 0}),
            "reference_wells": {assay: counts.get((sample, assay), {"detected": 0, "total": 0}) for assay in reference_assays},
            "target_ct_values": target_values,
            "target_ct_mean": target_mean,
            "target_ct_sd": _sd(target_values),
            "reference_ct_values": reference_values,
            "reference_ct_means": reference_means,
            "reference_ct_mean": reference_ct_mean,
            "delta_ct": delta_ct,
        }

    steps_by_sample = {sample: sample_steps(sample) for sample in dict.fromkeys([*all_samples, *baselines])}
    plan = plan_comparisons(all_samples, baselines, sample_groups or {}, comparison_controls, sample_metadata)
    concentrations = plan.concentrations
    resolved = resolve_all(plan, target_assay, steps_by_sample, all_samples, sample_metadata,
                           _excluded_genes(run_records, excluded_wells, [*reference_assays, target_assay]))
    baseline_values = {key: mean(steps_by_sample[s]["delta_ct"] for s in baseline.samples) for key, baseline in resolved.baselines.items()}
    effective = list(dict.fromkeys(s for baseline in resolved.baselines.values() for s in baseline.samples))
    before = set().union(*(baseline.before for baseline in resolved.baselines.values()))
    notes = comparison_notes(plan, resolved)

    rows: list[dict[str, Any]] = []
    for sample in all_samples:
        steps = steps_by_sample[sample]
        delta_ct = steps["delta_ct"]
        key = plan.key_of[sample]
        baseline = resolved.baselines.get(key)
        problem = resolved.problems.get(key)
        control_samples = baseline.samples if baseline else plan.controls[key]
        baseline_delta_ct = baseline_values.get(key)
        before_baseline = sample in before
        ddct = (
            delta_ct - baseline_delta_ct
            if delta_ct is not None and baseline_delta_ct is not None and not before_baseline
            else None
        )
        if ddct is not None and (not math.isfinite(ddct) or abs(ddct) > 1000):
            raise ValueError("Ct contrast is outside the supported numerical range; inspect raw Ct values.")
        rows.append(
            {
                "sample": sample,
                "run_id": run_id,
                "target_assay": target_assay,
                "reference_assays": reference_assays,
                **steps,
                "baseline_sample": "; ".join(control_samples),
                "baseline_samples": control_samples,
                "comparison_problem": problem,
                "concentration_nm": concentrations[sample],
                "baseline_delta_ct": baseline_delta_ct,
                "delta_delta_ct": ddct,
                "fold_change": 2 ** (-ddct) if ddct is not None else None,
                "log2fc": -ddct if ddct is not None else None,
                "result_status": "before_baseline" if before_baseline else "complete" if ddct is not None else "control_unavailable" if problem and delta_ct is not None else "missing_measurement",
            }
        )

    biological_groups = {s: with_concentration(g, concentrations.get(s)) if plan.mode != "shared" and g.strip() else g
                         for s, g in (sample_groups or {}).items() if s not in technical and s not in excluded}
    # Time points before a later baseline keep their condition in the saved setup but have no fold change to test.
    tested_groups = {s: g for s, g in biological_groups.items() if s not in before}
    statistics = summarize_groups(rows, tested_groups, effective, hit_threshold, statistics_method,
                                  f"All tested conditions of this gene {FAMILIES[plan.mode]}",
                                  chosen_controls=[s for controls in plan.controls.values() for s in controls], own_controls=plan.mode == "condition",
                                  sample_metadata=sample_metadata)
    return {
        "method_version": "3.6",
        "baseline_matching": plan.mode,
        # Under the labels of this result, which name a dose the scientist recorded separately.
        "comparison_controls": {biological_groups[s]: comparison_controls[g] for s, g in (sample_groups or {}).items()
                                if s in biological_groups and g in comparison_controls} if comparison_controls else {},
        "comparison_warnings": plan.warnings,
        "baseline_groups": [{"concentration_nm": key if plan.mode == "concentration" else None, "control": plan.labels[key], "baseline_samples": controls,
                             "effective_baseline_samples": resolved.baselines[key].samples if key in resolved.baselines else [],
                             "baseline_delta_ct": baseline_values.get(key), "problem": resolved.problems.get(key),
                             "baseline_note": resolved.baselines[key].note if key in resolved.baselines else None}
                            for key, controls in plan.controls.items()],
        "baseline_samples": baselines,
        "effective_baseline_samples": effective,
        "baseline_note": " ".join(notes) or None,
        "detection_notes": _detection_notes(all_samples, target_assay, reference_assays, counts),
        "sample_groups": biological_groups,
        "excluded_samples": sorted(excluded),
        "excluded_measurements": excluded_wells,
        "technical_control_samples": sorted(technical),
        "technical_control_measurement_count": sum(1 for r in raw_records if (run_id is None or r.get("run_id") == run_id) and r.get("sample") in technical),
        "hit_threshold": hit_threshold,
        "statistics": statistics,
        "run_id": run_id,
        "target_assay": target_assay,
        "reference_assays": reference_assays,
        "baseline_sample": "; ".join(effective),
        "baseline_delta_ct": next(iter(baseline_values.values())) if len(baseline_values) == 1 else None,
        "reference_method": "Arithmetic mean of the reference genes' mean Ct",
        "excluded_measurement_count": sum(
            1
            for record in run_records
            if record.get("omit", False)
            or record.get("ct") is None
            or (record.get("ct") is not None and not math.isfinite(float(record["ct"])))
            or str(record.get("status", "detected")).lower() != "detected"
        ),
        "samples": rows,
        "assays": assays,
    }
