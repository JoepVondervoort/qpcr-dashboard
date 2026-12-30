"""The Settings sheet of the Excel export: how the numbers were made, in words."""
from __future__ import annotations

from typing import Any, Callable, NamedTuple

from .export_rows import REPLACED, CultureRow, natural, reasons_to_check
from .review import measurement_id
from .significance import PAIRED, TESTS, WELCH

Record = dict[str, Any]
Result = dict[str, Any]

# What the scientist said about the replicates, by the test it leads to.
_REPLICATES = {WELCH: "Separate cultures of one batch; replicate 1 of one condition has nothing in particular to do with replicate 1 of another.",
               PAIRED: "Replicates with the same number (or the same biological unit) share a day, passage or donor."}

HOW_TO_READ = [
    ("Summary sheet", "One row per gene and condition. The numbers come from the Replicates sheet."),
    ("Replicates sheet", "One row per gene and culture, from the Ct of each qPCR well to the fold change."),
    ("Colours", "Blue: Ct values from your file. Black: formulas. Grey: fixed values from the app, namely the p-values and the log2 fold change to compare with."),
    ("Changing a value", "Change or remove a Ct and every fold change that uses it follows, also when the Ct belongs to a control. "
                         "Rows that then differ from the app turn yellow. P-values do not change: recalculate in the app for those."),
    ("Leaving out a culture", "Clear its cells from ΔCt to log2 fold change. Without any Ct, its formulas and those that use it as a control show #DIV/0! instead."),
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


def file_lines(name: str, files: list[str], version: str, exported_at: str, from_history: bool) -> list[Line]:
    contents = "One calculation from History, which can be older than what the app shows now." if from_history else "The current results of the experiment."
    return [Line("This file", heading=True), Line("Experiment", name), Line("Contents", contents), Line("Source files", ", ".join(files) or "unknown"),
            Line("Exported", _time(exported_at)), Line("Workbench version", version)]


def reading_lines() -> list[Line]:
    return [Line("How to read this file", heading=True), *(Line(*item) for item in HOW_TO_READ),
            Line("What the columns mean", heading=True), *(Line(*item) for item in COLUMNS)]


def _per_gene(label: str, results: list[Result], describe: Callable[[Result], tuple[str, str]]) -> list[Line]:
    """One line for the genes that share a text and its origin; it names them unless every gene does.

    describe gives the text, and the calculation it belongs to when equal texts of two calculations are not the same.
    """
    found = [(result["target_assay"], describe(result)) for result in results]
    shared = {what: ", ".join(gene for gene, other in found if other == what) for _, what in found}
    return [Line(label, text if len(shared) == 1 else f"{genes}: {text}") for (text, _), genes in shared.items()]


def _calculated(result: Result, results: list[Result]) -> str:
    """When the calculation of this result was finished: genes that were calculated together share one time."""
    batch = result.get("batch_id")
    return _time(max((r.get("created_at") or "" for r in results if r is result or batch and r.get("batch_id") == batch), default=""))


def _status(result: Result, revision: int, replaced: frozenset[tuple[str, str]]) -> str:
    reasons = reasons_to_check(result, revision, replaced)
    advice = [] if set(reasons) <= {REPLACED} else ["Recalculate in the app and export again."]
    return " ".join([*reasons, *advice]) or "Up to date with the experiment when it was exported."


def _statistics(result: Result) -> tuple[str, str]:
    """The test, and the calculation whose comparisons were corrected together."""
    statistics = result.get("statistics") or {}
    test = TESTS.get(statistics.get("method", ""))
    if test is None:
        return "No significance test", ""
    if statistics.get("waiting"):
        return f"{test}. No p-values yet: {statistics['waiting']}", ""
    # Earlier versions also corrected for planned comparisons that could not be tested.
    count = statistics.get("corrected_comparison_count", statistics.get("batch_planned_comparison_count") or statistics.get("planned_comparison_count"))
    correction = f"Holm correction for {count} comparison{'' if count == 1 else 's'}" if count else "No comparison could be tested"
    text = f"{test}. {correction}. {statistics.get('family', '')}. {statistics.get('software', '')}"
    return text.strip(), result.get("batch_id") or result["target_assay"]


def _design(result: Result) -> list[Line]:
    design = result.get("experiment_design") or {}
    statistics = result.get("statistics") or {}
    shared = None if statistics.get("waiting") else _REPLICATES.get(statistics.get("method", ""))
    return [*([Line("Replicates", shared)] if shared else []),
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


def _genes_without_result(results: list[Result], measured: list[str]) -> list[Line]:
    """Genes that failed, and measured genes that nobody calculated with the settings of these results."""
    failures = {e["target_assay"]: e["reason"] for r in results for e in r.get("batch_errors") or []}
    known = {gene for r in results for gene in (r["target_assay"], *r["reference_assays"])}
    reasons = {**{gene: "not calculated with the current settings of this run." for gene in measured if gene not in known}, **failures}
    calculated = {r["target_assay"] for r in results}
    return [Line("Gene without a result", f"{gene}: {reasons[gene]}") for gene in sorted(reasons, key=natural) if gene not in calculated]


def _without_condition(rows: list[CultureRow]) -> list[Line]:
    names = dict.fromkeys(row.culture for row in rows if not row.condition)
    return [Line("Not in the Summary", f"{', '.join(names)}: no condition was set.")] if names else []


def empty_run_lines(run_name: str) -> list[Line]:
    return [Line(f"Run: {run_name}", heading=True), Line("Status", "No results: this run is not in the file because it has not been calculated.")]


def run_lines(run_name: str, results: list[Result], rows: list[CultureRow], records: list[Record], revision: int,
              replaced: frozenset[tuple[str, str]], measured: list[str]) -> list[Line]:
    """The settings of one run. Its results share them, but each gene can come from another calculation."""
    newest = max(results, key=lambda r: r.get("created_at") or "")
    warnings = list(dict.fromkeys(w for r in results for w in r.get("comparison_warnings") or []))
    open_findings = (newest.get("qc_summary") or {}).get("unresolved_count")
    return [
        Line(f"Run: {run_name}", heading=True),
        *_per_gene("Status", results, lambda r: (_status(r, revision, replaced), "")),
        *_per_gene("Calculated", results, lambda r: (_calculated(r, results), "")),
        Line("Reference genes", ", ".join(newest["reference_assays"])),
        *_control_lines(rows),
        *(Line("To check", warning) for warning in warnings),
        *([Line("To check", f"{open_findings} quality finding{'' if open_findings == 1 else 's'} not reviewed when this was calculated.")] if open_findings else []),
        *_genes_without_result(results, measured),
        *_without_condition(rows),
        *(Line("Culture left out", f"{sample}: {(newest.get('exclusion_reasons') or {}).get(sample) or 'no reason recorded'}") for sample in newest.get("excluded_samples") or []),
        *_well_lines(results, records),
        *([Line("Technical controls", f"{', '.join(newest['technical_control_samples'])} (not in the calculation)")] if newest.get("technical_control_samples") else []),
        *_per_gene("Significance test", results, _statistics),
        *([Line("Fold-change threshold", f"{newest['hit_threshold']:g}×")] if newest.get("hit_threshold") else []),
        *_design(newest),
        Line("Method version", str(newest.get("method_version", "unknown"))),
    ]

