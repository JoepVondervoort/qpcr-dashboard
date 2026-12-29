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
from .review import measurement_id
from .statistics import DESCRIPTIVE_REASON

Record = dict[str, Any]
Result = dict[str, Any]
# Differences below this are rounding, never another result.
TOLERANCE = 1e-6
UNKNOWN_WELLS = "not recorded"
OUT_OF_DATE = "Out of date: the samples, design or left-out wells changed after this was calculated."


class GeneCts(NamedTuple):
    """The Ct values of one gene in one culture that entered its mean."""
    gene: str
    wells: str
    values: list[float]


class CultureRow(NamedTuple):
    gene: str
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


def is_out_of_date(result: Result, revision: int) -> bool:
    return result.get("context_revision") != revision or requires_concentration_review(result)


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
    return GeneCts(gene, _well_text(used, several_plates) if known else UNKNOWN_WELLS, values)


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
        found.append((name, CultureRow(target, run_name, groups.get(sample, ""), sample, against, is_control, genes[0], genes[1:],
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
    return abs((steps.log2 or 0) - (row.app_log2 or 0)) > TOLERANCE


# --- conditions -----------------------------------------------------------------------------------------------

def _assumed(result: Result, splits: list[Record]) -> dict[str, str]:
    """Conditions whose cultures the workbench assumed from the plate, while nobody confirmed them."""
    groups, wells = result.get("sample_groups") or {}, result.get("sample_wells") or {}
    found = {}
    for split in splits:
        if split["run_id"] != result.get("run_id") or split.get("confirmed"):
            continue
        for culture in set(split["wells"].values()) & set(groups):
            own = {well for well, name in split["wells"].items() if name == culture}
            if culture not in wells or own <= {well.rpartition("!")[2] for well in wells[culture]}:
                found[groups[culture]] = f"{split['cultures']} cultures × {split['wells_per_culture']} qPCR wells is assumed, not confirmed."
    return found


def _control_note(result: Result, controls: list[str]) -> list[str]:
    """Why 1× is a later time point than the one that was chosen."""
    groups = result.get("baseline_groups")
    if groups is None:
        return [result["baseline_note"]] if result.get("baseline_note") else []
    return [g["baseline_note"] for g in groups if g.get("baseline_note") and g.get("effective_baseline_samples") == controls]


def _test(result: Result, comparison: Record | None) -> str:
    if comparison is None:
        return ""
    if comparison.get("status") == "tested":
        return "Welch’s t-test on ΔCt, two-sided"
    chosen = (result.get("statistics") or {}).get("method") == "welch" or comparison.get("reason") != DESCRIPTIVE_REASON
    return f"Not tested: {comparison['reason'] if chosen and comparison.get('reason') else 'no significance test was chosen.'}"


def summary_rows(result: Result, rows: list[CultureRow], revision: int, splits: list[Record]) -> list[SummaryRow]:
    """One row per condition, in the order of its cultures."""
    comparisons = {c["condition"]: c for c in (result.get("statistics") or {}).get("comparisons", [])}
    assumed, saved = _assumed(result, splits), {r["sample"]: r for r in result["samples"]}
    stale = [OUT_OF_DATE] if is_out_of_date(result, revision) else []
    found = []
    for condition in dict.fromkeys(row.condition for row in rows if row.condition):
        members = [row for row in rows if row.condition == condition]
        first, missing = members[0], sum(row.app_log2 is None for row in members)
        reasons = list(dict.fromkeys(row.notes[0] for row in members if row.app_log2 is None))
        lost = [f"{missing} of {len(members)} cultures {'has' if missing == 1 else 'have'} no fold change: {' '.join(reasons)}"] if missing else []
        comparison = comparisons.get(condition)
        found.append(SummaryRow(first.gene, first.run, condition, first.against, [row.culture for row in members],
                                (comparison or {}).get("p_value"), (comparison or {}).get("adjusted_p_value"), _test(result, comparison),
                                [*stale, *lost, *_control_note(result, controls_of(result, saved[first.culture])), *([assumed[condition]] if condition in assumed else [])]))
    return found
