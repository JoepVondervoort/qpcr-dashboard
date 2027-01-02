"""What each row of the Excel export says and rests on, before any cell is written.

One row per culture and gene: the Ct values that were used, the wells they came from, the cultures that define 1×, and
the reason when there is no fold change. The numbers in between are calculated here with the formulas of the workbook.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from itertools import groupby
import math
import re
from statistics import mean
from typing import Any, NamedTuple

from .concentrations import requires_concentration_review
from .contexts import requires_context_review
from .outdated import requires_dose_review, requires_time_review
from .review import measurement_id
from .significance import TESTS
from .statistics import NO_TEST_REASONS

Record = dict[str, Any]
Result = dict[str, Any]
# Differences below this are rounding, never another result.
TOLERANCE = 1e-6
UNKNOWN = "not recorded"
OUT_OF_DATE = "Out of date: the samples, design or left-out wells changed after this was calculated."
REVISION_UNKNOWN = "Calculated by an earlier version that did not record the samples and design it used, so it can be out of date."
DOSES_NOT_MATCHED = "Calculated by an earlier version that did not match each dose with its own control. Check the controls in the app."
CELL_LINES_POOLED = "Cultures of different cell lines or confluencies were calculated as one condition. Check the conditions in the app, then calculate again."
DOSES_MISREAD = "An earlier version may have misread a dose with a comma in a sample name (0,5 nM as 5 nM). Check the doses in step 1 in the app, then calculate again."
TIMES_MISREAD = "An earlier version may have misread a time point with a comma in a sample name (0,5 h as 5 hours). Check the time points in step 1 in the app, then calculate again."
REPLACED = "Earlier calculation: the app has a newer result, or newer settings, for this gene."


class GeneCts(NamedTuple):
    """The Ct values of one gene in one culture that entered its mean."""
    gene: str
    wells: str
    values: list[float]


class CultureRow(NamedTuple):
    gene: str
    # Runs can share a name, so rows are found by run_id and shown with run.
    run_id: str
    run: str
    condition: str
    culture: str
    against: str
    is_control: bool
    target: GeneCts
    references: list[GeneCts]
    # The cultures whose mean ΔCt defines 1×; empty when this culture has no fold change.
    controls: list[str]
    app_log2: float | None
    notes: list[str]


class Steps(NamedTuple):
    target_mean: float | None
    reference_means: list[float | None]
    reference_mean: float | None
    delta_ct: float | None
    control_delta_ct: float | None = None
    delta_delta_ct: float | None = None
    fold_change: float | None = None
    log2: float | None = None


class SummaryRow(NamedTuple):
    gene: str
    run_id: str
    run: str
    condition: str
    against: str
    cultures: list[str]
    p_value: float | None
    adjusted_p_value: float | None
    test: str
    notes: list[str]


def natural(text: str) -> list[tuple[int, int, str]]:
    """Sorts "Day 3" before "Day 14", without regard to capitals."""
    return [(0, int(part), "") if part.isdecimal() else (1, 0, part) for part in re.split(r"(\d+)", text.casefold()) if part]


def controls_of(result: Result, row: Record) -> list[str]:
    """The cultures that this row was compared with, also in results of earlier versions."""
    single = [result["baseline_sample"]] if result.get("baseline_sample") else []
    return row.get("baseline_samples") or result.get("effective_baseline_samples") or result.get("baseline_samples") or single


def reasons_to_check(result: Result, revision: int, replaced: frozenset[tuple[str, str]]) -> list[str]:
    """Why these may not be the numbers to use now."""
    saved = result.get("context_revision")
    return [*([REPLACED] if (result.get("run_id", ""), result["target_assay"]) in replaced else []),
            *([DOSES_NOT_MATCHED] if requires_concentration_review(result) else []),
            *([CELL_LINES_POOLED] if requires_context_review(result) else []),
            *([DOSES_MISREAD] if requires_dose_review(result) else []),
            *([TIMES_MISREAD] if requires_time_review(result) else []),
            *([] if saved == revision else [REVISION_UNKNOWN if saved is None else OUT_OF_DATE])]


# --- wells ----------------------------------------------------------------------------------------------------

def left_out_reason(record: Record, exclusions: dict[str, str]) -> str | None:
    if reason := exclusions.get(measurement_id(record)):
        return reason
    if record.get("omit"):
        return "omitted by the instrument"
    detected = record.get("ct") is not None and math.isfinite(float(record["ct"])) and str(record.get("status", "detected")).lower() == "detected"
    return None if detected else "no Ct"


def records_by_culture(result: Result, records: list[Record]) -> dict[tuple[str, str], list[Record]]:
    """The measurements per culture and gene, by the wells each culture had when this was calculated."""
    names = {well: sample for sample, wells in (result.get("sample_wells") or {}).items() for well in wells}
    found: dict[tuple[str, str], list[Record]] = defaultdict(list)
    for record in records:
        if record.get("run_id") == result.get("run_id"):
            name = names.get(f"{record.get('sheet', '')}!{record['well']}") if names else record["sample"]
            if name is not None:
                found[(str(name), record["assay"])].append(record)
    return found


def _well_text(records: list[Record], several_plates: bool) -> str:
    if not several_plates:
        return ", ".join(r["well"] for r in records)
    return "; ".join(f"{plate}: {', '.join(r['well'] for r in members)}" for plate, members in groupby(records, key=lambda r: r.get("plate")))


def _gene_cts(gene: str, values: list[float], records: list[Record], exclusions: dict[str, str], several_plates: bool) -> GeneCts:
    """Wells are named only while they still hold exactly the Ct values that were used."""
    used = [r for r in records if left_out_reason(r, exclusions) is None]
    known = [float(r["ct"]) for r in used] == [float(value) for value in values]
    return GeneCts(gene, _well_text(used, several_plates) if known else UNKNOWN, values)


def _left_out(gene: str, records: list[Record], exclusions: dict[str, str]) -> list[str]:
    found = [(r, reason) for r in records if (reason := left_out_reason(r, exclusions))]
    return [f"{r['well']} ({gene}{'' if r.get('ct') is None else format(r['ct'], ' .2f')}): {reason}" for r, reason in found]


# --- cultures -------------------------------------------------------------------------------------------------

def _against(result: Result, row: Record) -> tuple[str, str, bool]:
    """The name of the control, how it is shown in the row of this culture, and whether the culture belongs to it."""
    groups = result.get("sample_groups") or {}
    controls, own = controls_of(result, row), groups.get(row["sample"])
    sizes = Counter(groups.get(r["sample"]) for r in result["samples"])
    used = Counter(groups.get(s) or s for s in controls)

    def part(label: str) -> str:
        return f" ({used[label]} of {sizes[label]} cultures)" if label in sizes and used[label] < sizes[label] else ""
    is_control = row["sample"] in controls or bool(own) and own in used
    name = " + ".join(used)
    if row.get("result_status") == "before_baseline":
        return name, "", False
    return name, f"control{part(own or '')}" if is_control else " + ".join(f"{label}{part(label)}" for label in used), is_control


def _no_fold_change(row: Record, genes: list[GeneCts]) -> list[str]:
    if row.get("fold_change") is not None:
        return []
    if missing := [gene.gene for gene in genes if not gene.values]:
        return [f"No usable Ct for {', '.join(missing)}, so ΔCt cannot be calculated."]
    if row.get("result_status") == "before_baseline":
        return ["Before the first time point where the gene was detected, which defines 1×."]
    return [row.get("comparison_problem") or "The control has no usable ΔCt."]


def culture_rows(result: Result, records: list[Record], run_name: str) -> list[CultureRow]:
    """The cultures of one gene in one run, with each control before the conditions compared with it."""
    exclusions, groups = result.get("excluded_measurements") or {}, result.get("sample_groups") or {}
    measured, target = records_by_culture(result, records), result["target_assay"]
    several_plates = len({r.get("plate") for r in records if r.get("run_id") == result.get("run_id")}) > 1
    found = []
    for row in result["samples"]:
        sample = row["sample"]
        values = {target: row["target_ct_values"], **{gene: row["reference_ct_values"].get(gene, []) for gene in result["reference_assays"]}}
        genes = [_gene_cts(gene, cts, measured[(sample, gene)], exclusions, several_plates) for gene, cts in values.items()]
        left_out = [text for gene in values for text in _left_out(gene, measured[(sample, gene)], exclusions)]
        name, against, is_control = _against(result, row)
        has_fold_change = row.get("fold_change") is not None
        notes = [*_no_fold_change(row, genes), *([f"Left out: {'; '.join(left_out)}"] if left_out else [])]
        found.append((name, CultureRow(target, result.get("run_id", ""), run_name, groups.get(sample, ""), sample, against, is_control, genes[0], genes[1:],
                                       controls_of(result, row) if has_fold_change else [], row.get("log2fc"), notes)))
    order = sorted(found, key=lambda item: (natural(item[0]), not item[1].is_control, natural(item[1].condition), natural(item[1].culture)))
    return [row for _, row in order]


def _mean(values: list[float | None]) -> float | None:
    known = [value for value in values if value is not None]
    return mean(known) if known and len(known) == len(values) else None


def _delta(row: CultureRow) -> Steps:
    target, references = _mean([*row.target.values]), [_mean([*gene.values]) for gene in row.references]
    reference = _mean(references)
    return Steps(target, references, reference, target - reference if target is not None and reference is not None else None)


def calculate(rows: list[CultureRow]) -> list[Steps]:
    """What the formulas of the workbook give for the cultures of one gene in one run."""
    deltas = {row.culture: _delta(row) for row in rows}

    def finish(row: CultureRow) -> Steps:
        steps = deltas[row.culture]
        control = _mean([deltas[name].delta_ct if name in deltas else None for name in row.controls])
        if steps.delta_ct is None or control is None:
            return steps
        difference = steps.delta_ct - control
        return steps._replace(control_delta_ct=control, delta_delta_ct=difference, fold_change=2 ** -difference, log2=-difference)
    return [finish(row) for row in rows]


def differs(steps: Steps, row: CultureRow) -> bool:
    if steps.log2 is None or row.app_log2 is None:
        return (steps.log2 is None) != (row.app_log2 is None)
    return abs(steps.log2 - row.app_log2) > TOLERANCE


# --- conditions -----------------------------------------------------------------------------------------------

def _split_note(split: Record) -> str:
    if split.get("edited"):
        return f"{split['cultures']} culture{'' if split['cultures'] == 1 else 's'}, edited well by well, {'is' if split['cultures'] == 1 else 'are'} not confirmed yet."
    return f"{split['cultures']} cultures × {split['wells_per_culture']} qPCR wells is assumed, not confirmed."


def _assumed(result: Result, splits: list[Record]) -> dict[str, str]:
    """Conditions whose cultures the workbench assumed from the plate, while nobody confirmed them."""
    groups, wells = result.get("sample_groups") or {}, result.get("sample_wells") or {}
    in_run = [split for split in splits if split["run_id"] == result.get("run_id")]

    def wells_of(culture: str, among: list[Record]) -> set[str]:
        return {well for split in among for well, name in split["wells"].items() if name == culture}

    def belongs(culture: str, split: Record) -> bool:
        """A culture of another condition can hold a well that was moved out of this split: it belongs where most of its wells are."""
        if max(in_run, key=lambda s: len(wells_of(culture, [s])))["sample"] != split["sample"]:
            return False
        if culture not in wells:
            return True
        saved = {well.rpartition("!")[2] for well in wells[culture]}
        return wells_of(culture, [split]) <= saved <= wells_of(culture, in_run)
    return {groups[culture]: _split_note(split) for split in in_run if not split.get("confirmed")
            for culture in sorted(set(split["wells"].values()) & set(groups)) if belongs(culture, split)}


def _control_note(result: Result, controls: list[str]) -> list[str]:
    """Why 1× is a later time point than the one that was chosen."""
    groups = result.get("baseline_groups")
    if groups is None:
        return [result["baseline_note"]] if result.get("baseline_note") else []
    return [g["baseline_note"] for g in groups if g.get("baseline_note") and g.get("effective_baseline_samples") == controls]


def _test(result: Result, comparison: Record | None) -> str:
    if comparison is None:
        return ""
    method = (result.get("statistics") or {}).get("method")
    if comparison.get("status") == "tested":
        pairs = comparison.get("pairs")
        return f"{TESTS[method]}{f', {len(pairs)} pairs' if pairs else ''}"
    if comparison.get("status") == "waiting":
        return f"No p-value yet: {comparison['reason']}"
    reason = comparison.get("reason")
    return f"Not tested: {'no significance test was chosen.' if not reason or reason in NO_TEST_REASONS else reason}"


def _other_in_app(members: list[tuple[CultureRow, Steps]]) -> list[str]:
    count = sum(differs(steps, row) for row, steps in members)
    return [f"{count} of {len(members)} cultures {'has' if count == 1 else 'have'} another fold change in the app: "
            "recalculate this run before you rely on it."] if count else []


def _without_result(members: list[CultureRow]) -> list[str]:
    missing = [row for row in members if row.app_log2 is None]
    reasons = dict.fromkeys(row.notes[0] for row in missing if row.notes)
    return [f"{len(missing)} of {len(members)} cultures {'has' if len(missing) == 1 else 'have'} no fold change: {' '.join(reasons)}"] if missing else []


def summary_rows(result: Result, rows: list[CultureRow], steps: list[Steps], to_check: list[str], splits: list[Record]) -> list[SummaryRow]:
    """One row per condition, in the order of its cultures. Every row carries what there is to check about the result."""
    comparisons = {c["condition"]: c for c in (result.get("statistics") or {}).get("comparisons", [])}
    assumed, saved = _assumed(result, splits), {r["sample"]: r for r in result["samples"]}
    found = []
    for condition in dict.fromkeys(row.condition for row in rows if row.condition):
        placed = [(row, step) for row, step in zip(rows, steps) if row.condition == condition]
        members = [row for row, _ in placed]
        first, comparison = members[0], comparisons.get(condition)
        found.append(SummaryRow(first.gene, first.run_id, first.run, condition, first.against, [row.culture for row in members],
                                (comparison or {}).get("p_value"), (comparison or {}).get("adjusted_p_value"), _test(result, comparison),
                                [*to_check, *_other_in_app(placed), *_without_result(members), *_control_note(result, controls_of(result, saved[first.culture])),
                                 *([assumed[condition]] if condition in assumed else [])]))
    return found
