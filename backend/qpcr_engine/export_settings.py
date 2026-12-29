"""The Settings sheet of the Excel export: how the numbers were made, in words."""
from __future__ import annotations

from typing import Any, NamedTuple

from .export_rows import OUT_OF_DATE, CultureRow, is_out_of_date, natural
from .review import measurement_id

Record = dict[str, Any]
Result = dict[str, Any]

_DESIGNS = {"independent": "Independent cultures", "paired": "Paired", "blocked": "Blocked", "repeated": "Repeated measurements"}

HOW_TO_READ = [
    ("Summary sheet", "One row per gene and condition. The numbers come from the Replicates sheet."),
    ("Replicates sheet", "One row per gene and culture, from the Ct of each qPCR well to the fold change."),
    ("Colours", "Blue: Ct values from your file. Black: formulas. Grey: fixed values from the app, namely the p-values and the log2 fold change to compare with."),
    ("Changing a value", "Change or remove a Ct and every fold change that uses it follows, also when the Ct belongs to a control. "
                         "Rows that then differ from the app turn yellow. P-values do not change: recalculate in the app for those."),
    ("Sorting", "Do not sort the Replicates sheet: Control ΔCt points to the rows of the control cultures. Filtering is safe, and so is sorting the Summary sheet."),
]

COLUMNS = [
    ("Target mean Ct", "Mean of the qPCR wells of this culture. qPCR wells never count as replicates."),
    ("Reference mean Ct", "Mean of the reference genes. Each gene is averaged over its own wells first and counts the same."),
    ("ΔCt", "Target mean Ct − reference mean Ct."),
    ("Control ΔCt", "Mean ΔCt of the cultures of the control. This defines 1×."),
    ("ΔΔCt", "ΔCt − control ΔCt."),
    ("Fold change", "2^(−ΔΔCt) for one culture. In the Summary sheet it is the geometric mean of the cultures, 2^(mean log2 fold change), as in the charts "
                    "with a log₂ axis. A chart with a linear axis shows the ordinary mean of the same cultures."),
    ("log2 fold change", "−ΔΔCt: +1 is twice as much, −1 is half as much."),
    ("Cultures (n)", "The number of cultures with a fold change."),
    ("SD of log2 fold change", "Variation between the cultures. “Fold change − 1 SD” and “+ 1 SD” are the ends of the error bars on a log₂ axis."),
    ("p-value", "Calculated by the app on the ΔCt of the cultures. The adjusted p-value takes into account how many comparisons were made."),
]


class Line(NamedTuple):
    """A row of the sheet; a line without a setting is a heading."""
    setting: str
    value: str = ""
    heading: bool = False


def _time(value: str | None) -> str:
    return f"{value[:10]} {value[11:16]} UTC" if value and len(value) >= 16 else value or "unknown"


def file_lines(name: str, files: list[str], version: str, exported_at: str) -> list[Line]:
    return [Line("This file", heading=True), Line("Experiment", name), Line("Source files", ", ".join(files) or "unknown"),
            Line("Exported", _time(exported_at)), Line("Workbench version", version)]


def reading_lines() -> list[Line]:
    return [Line("How to read this file", heading=True), *(Line(*item) for item in HOW_TO_READ),
            Line("What the columns mean", heading=True), *(Line(*item) for item in COLUMNS)]


def _statistics(result: Result) -> str:
    statistics = result.get("statistics") or {}
    if statistics.get("method") != "welch":
        return "No significance test"
    planned = statistics.get("batch_planned_comparison_count") or statistics.get("planned_comparison_count")
    return f"Welch’s t-test on ΔCt, two-sided. Holm correction for {planned} comparisons. {statistics.get('family', '')}. {statistics.get('software', '')}".strip()


def _design(result: Result) -> list[Line]:
    design = result.get("experiment_design") or {}
    kind = _DESIGNS.get(design.get("design_type", ""))
    return [*([Line("Experimental design", f"{kind}{'' if design.get('confirmed') else ' (not confirmed)'}")] if kind else []),
            *(Line(label, design[key]) for label, key in [("One replicate is", "experimental_unit"), ("Time is counted from", "time_origin"),
                                                          ("Note on reference genes", "reference_validation_note")] if design.get(key)),
            Line("Amplification efficiency", design.get("efficiency_note") or "Taken as 100% for every gene: one cycle is a factor of two.")]


def _well_lines(results: list[Result], records: list[Record]) -> list[Line]:
    reasons = {key: reason for result in results for key, reason in (result.get("excluded_measurements") or {}).items()}
    run = results[0].get("run_id")
    found = [(r, reasons[measurement_id(r)]) for r in records if r.get("run_id") == run and measurement_id(r) in reasons]

    def cycle(record: Record) -> str:
        return "" if record.get("ct") is None else f", Ct {record['ct']:.2f}"
    return [Line("qPCR well left out", f"{r['well']} ({r['sample']}, {r['assay']}{cycle(r)}): {reason}") for r, reason in found]


def _control_lines(rows: list[CultureRow]) -> list[Line]:
    """What each condition is compared with; per gene where a gene needed another control."""
    against: dict[str, dict[str, list[str]]] = {}
    for row in rows:
        if row.condition and row.against and not row.is_control:
            names = against.get(row.condition, {})
            genes = names.get(row.against, [])
            against = {**against, row.condition: {**names, row.against: genes if row.gene in genes else [*genes, row.gene]}}

    def only_for(genes: list[str], several: bool) -> str:
        return f" for {', '.join(genes)}" if several else ""
    return [Line("Control", f"{condition}: compared with {name}{only_for(genes, len(found) > 1)}")
            for condition, found in sorted(against.items(), key=lambda item: natural(item[0])) for name, genes in found.items()]


def run_lines(run_name: str, results: list[Result], rows: list[CultureRow], records: list[Record], revision: int) -> list[Line]:
    """The settings of one run. All its current results share them; notes and failures can differ per gene."""
    newest = max(results, key=lambda r: r.get("created_at") or "")
    stale = any(is_out_of_date(r, revision) for r in results)
    warnings = list(dict.fromkeys(w for r in results for w in r.get("comparison_warnings") or []))
    failures = {e["target_assay"]: e["reason"] for r in results for e in r.get("batch_errors") or []}
    calculated = {r["target_assay"] for r in results}
    open_findings = (newest.get("qc_summary") or {}).get("unresolved_count")
    return [
        Line(f"Run: {run_name}", heading=True),
        Line("Status", f"{OUT_OF_DATE} Recalculate in the app and export again." if stale else "Up to date with the experiment when it was exported."),
        Line("Calculated", _time(newest.get("created_at"))),
        Line("Reference genes", ", ".join(newest["reference_assays"])),
        *_control_lines(rows),
        *(Line("To check", warning) for warning in warnings),
        *([Line("To check", f"{open_findings} quality finding{'' if open_findings == 1 else 's'} not reviewed when this was calculated.")] if open_findings else []),
        *(Line("Gene without a result", f"{gene}: {reason}") for gene, reason in sorted(failures.items()) if gene not in calculated),
        *(Line("Culture left out", f"{sample}: {(newest.get('exclusion_reasons') or {}).get(sample) or 'no reason recorded'}") for sample in newest.get("excluded_samples") or []),
        *_well_lines(results, records),
        *([Line("Technical controls", f"{', '.join(newest['technical_control_samples'])} (not in the calculation)")] if newest.get("technical_control_samples") else []),
        Line("Significance test", _statistics(newest)),
        *([Line("Fold-change threshold", f"{newest['hit_threshold']:g}×")] if newest.get("hit_threshold") else []),
        *_design(newest),
        Line("Method version", str(newest.get("method_version", "unknown"))),
    ]

