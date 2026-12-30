"""One Excel file for an experiment: a summary per condition, one row per culture, and the settings.

Every step from Ct to fold change is a formula, so that a scientist can follow it and try a change. Each formula is
stored with its value: Excel's Protected View, R and pandas do not calculate and would otherwise show nothing.
"""
from __future__ import annotations

from collections import Counter
from io import BytesIO
from itertools import count, groupby
import math
from typing import Any, NamedTuple

from .export_rows import TOLERANCE, UNKNOWN, CultureRow, Steps, SummaryRow, calculate, culture_rows, differs, natural, reasons_to_check, summary_rows
from .export_settings import Line, empty_run_lines, file_lines, reading_lines, run_lines

Record = dict[str, Any]

MIME_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
_LONGEST_TEXT = 32767  # Excel's limit for one cell.
_NARROWEST, _WIDEST = 11, 48  # Characters, for columns that are as wide as their longest text.
_WIDE_LETTERS = 1.1  # Excel counts a column in digits; capitals are wider.
_ROUNDS_TO_ZERO = .005  # In the two decimals of the file.
_SMALL, _SCIENTIFIC = .01, "0.00E+00"
_CT, _INPUT_BLUE, _APP_GREY, _RULE, _HEADER_FILL, _CHANGED_FILL = "0.00", "#1D4ED8", "#6B7280", "#9CA3AF", "#F3F4F6", "#FDE68A"
_STEPS_DIFFER = "These steps do not give the fold change of the app. Recalculate this run before you rely on it."


class MissingPackage(RuntimeError):
    """The installation lacks the package that writes Excel files."""


class Export(NamedTuple):
    name: str
    results: list[Record]
    records: list[Record]
    runs: list[Record]
    files: list[str]
    revision: int
    splits: list[Record]
    version: str
    exported_at: str
    # One saved calculation, instead of the current results of every run.
    from_history: bool = False
    # Results, by run and gene, for which the app has something newer.
    replaced: frozenset[tuple[str, str]] = frozenset()
    # The genes measured in each run, to name those without a result.
    genes: dict[str, list[str]] = {}


class Column(NamedTuple):
    key: Any
    title: str
    # Without a width, the column fits its longest text.
    width: float | None = None


class Cell(NamedTuple):
    """A text, a number, or a formula with its value."""
    value: str | float | None
    formula: str = ""
    number: str = ""
    color: str = ""


def _fold_format(value: float | None) -> str:
    """About three significant figures, as in the app."""
    if not value or not math.isfinite(value):
        return _CT
    # Rounded first, so that 0.9999999 is written as 1.00 and not as 1.000.
    shown = float(f"{value:.3g}")
    # From 1 up, the format follows the value when someone changes a Ct in the file.
    return "[>=100]0;[>=10]0.0;0.00" if shown >= 1 else "0.000" if shown >= .1 else "0.0000" if shown >= _SMALL else _SCIENTIFIC


def _formula(text: str, value: float | None, number: str = _CT) -> Cell | None:
    return None if value is None else Cell(value, f"={text}", number)


class _Writer:
    """Cells with the few formats of this file. Text is never read as a formula or a link, whatever a sample is called."""

    def __init__(self, book: Any):
        self.book, self._formats = book, {}

    def format(self, **properties: Any) -> Any:
        key = tuple(sorted(properties.items()))
        if key not in self._formats:
            self._formats = {**self._formats, key: self.book.add_format({"valign": "top", **properties})}
        return self._formats[key]

    def put(self, sheet: Any, row: int, column: int, cell: Cell | None, **extra: Any) -> None:
        style = {**extra, **({"num_format": cell.number} if cell and cell.number else {}), **({"font_color": cell.color} if cell and cell.color else {})}
        if cell is None or cell.value is None or cell.value == "":
            if extra:
                sheet.write_blank(row, column, None, self.format(**style))
        elif cell.formula:
            sheet.write_formula(row, column, cell.formula, self.format(**style), cell.value)
        elif isinstance(cell.value, str):
            sheet.write_string(row, column, cell.value[:_LONGEST_TEXT], self.format(**{"text_wrap": len(cell.value) > _WIDEST, **style}))
        else:
            sheet.write_number(row, column, cell.value, self.format(**style))

    def table(self, sheet: Any, columns: list[Column], rows: list[dict[Any, Cell | None]], new_block: list[bool], frozen: int) -> None:
        for index, column in enumerate(columns):
            longest = max((len(str(cell.value)) for cells in rows if (cell := cells.get(column.key)) and cell.value is not None), default=0)
            sheet.set_column(index, index, column.width or min(_WIDEST, max(_NARROWEST, longest * _WIDE_LETTERS + 2)))
            self.put(sheet, 0, index, Cell(column.title), bold=True, text_wrap=True, bg_color=_HEADER_FILL, bottom=1, bottom_color=_RULE)
        sheet.set_row(0, 48)
        for number, (cells, starts) in enumerate(zip(rows, new_block), start=1):
            for index, column in enumerate(columns):
                self.put(sheet, number, index, cells.get(column.key), **({"top": 1, "top_color": _RULE} if starts and number > 1 else {}))
        sheet.freeze_panes(1, frozen)
        sheet.set_landscape()
        sheet.fit_to_pages(1, 0)
        sheet.repeat_rows(0)


def _without_minus_zero(writer: _Writer, sheet: Any, letter: str, last: int) -> None:
    """Rounding leaves a control at -0.0000000000000001: shown as 0.00, while its value stays what it is."""
    sheet.conditional_format(f"{letter}2:{letter}{last}", {"type": "cell", "criteria": "between", "minimum": -_ROUNDS_TO_ZERO, "maximum": 0,
                                                          "format": writer.book.add_format({"num_format": "0.00;0.00"})})


def _small_fold_changes(writer: _Writer, sheet: Any, letters: list[str], last: int) -> None:
    """Two decimals would show 0.00 when someone changes a Ct in the file and little is left."""
    for letter in letters:
        sheet.conditional_format(f"{letter}2:{letter}{last}", {"type": "cell", "criteria": "less than", "value": _SMALL, "format": writer.book.add_format({"num_format": _SCIENTIFIC})})


def _letters(columns: list[Column]) -> dict[Any, str]:
    from xlsxwriter.utility import xl_col_to_name
    return {column.key: xl_col_to_name(index) for index, column in enumerate(columns)}


def _areas(letter: str, numbers: list[int]) -> str:
    """Cells of one column, with neighbours as a range: $W$2:$W$4,$W$9."""
    ordered = sorted(numbers)
    blocks = [[n for _, n in block] for _, block in groupby(enumerate(ordered), key=lambda item: item[1] - item[0])]
    return ",".join(f"${letter}${b[0]}" if len(b) == 1 else f"${letter}${b[0]}:${letter}${b[-1]}" for b in blocks)


# --- Replicates -----------------------------------------------------------------------------------------------

def _culture_columns(rows: list[CultureRow], several_runs: bool) -> list[Column]:
    references = list(dict.fromkeys(gene.gene for row in rows for gene in row.references))
    wells = {None: max(len(row.target.values) for row in rows),
             **{name: max(len(gene.values) for row in rows for gene in row.references if gene.gene == name) for name in references}}

    def gene_columns(gene: str | None) -> list[Column]:
        title = "Target" if gene is None else f"{gene} (gene)" if gene.casefold() in ("target", "reference") else gene
        return [Column(("wells", gene), f"{title} wells"), *(Column(("ct", gene, n), f"{title} Ct {n + 1}", 8) for n in range(max(1, wells[gene]))),
                Column(("mean", gene), f"{title} mean Ct", 9)]
    return [Column("gene", "Gene"), *_run_column(several_runs), Column("condition", "Condition"), Column("culture", "Culture"), Column("against", "Compared with"),
            *gene_columns(None), *(column for gene in references for column in gene_columns(gene)),
            Column("reference", "Reference mean Ct", 10), Column("delta", "ΔCt", 8), Column("control", "Control ΔCt", 9), Column("ddct", "ΔΔCt", 8),
            Column("fold", "Fold change", 10), Column("log2", "log2 fold change", 10), Column("app", "log2 fold change in the app", 13), Column("note", "Note", 60)]


def _run_column(several_runs: bool) -> list[Column]:
    return [Column("run", "Run")] if several_runs else []


def _culture_cells(row: CultureRow, steps: Steps, number: int, at: dict[Any, str], row_of: dict[tuple[str, str, str], int]) -> dict[Any, Cell | None]:
    def gene_cells(gene: Any, key: str | None, average: float | None) -> dict[Any, Cell | None]:
        cts = [name for name in at if isinstance(name, tuple) and name[:2] == ("ct", key)]
        return {("wells", key): Cell(gene.wells), **{("ct", key, n): Cell(value, number=_CT, color=_INPUT_BLUE) for n, value in enumerate(gene.values)},
                ("mean", key): _formula(f"AVERAGE({at[cts[0]]}{number}:{at[cts[-1]]}{number})", average)}
    here = {key: f"{letter}{number}" for key, letter in at.items()}
    controls = [row_of[(row.gene, row.run_id, name)] for name in row.controls if (row.gene, row.run_id, name) in row_of]
    notes = [*([_STEPS_DIFFER] if differs(steps, row) else []), *row.notes]
    return {"gene": Cell(row.gene), "run": Cell(row.run), "condition": Cell(row.condition), "culture": Cell(row.culture), "against": Cell(row.against),
            **gene_cells(row.target, None, steps.target_mean),
            **{key: cell for gene, average in zip(row.references, steps.reference_means) for key, cell in gene_cells(gene, gene.gene, average).items()},
            "reference": _formula(f"AVERAGE({','.join(here[('mean', gene.gene)] for gene in row.references)})", steps.reference_mean),
            "delta": _formula(f"{here[('mean', None)]}-{here['reference']}", steps.delta_ct),
            "control": _formula(f"AVERAGE({_areas(at['delta'], controls)})", steps.control_delta_ct),
            "ddct": _formula(f"{here['delta']}-{here['control']}", steps.delta_delta_ct),
            "fold": _formula(f"2^(-{here['ddct']})", steps.fold_change, _fold_format(steps.fold_change)),
            "log2": _formula(f"-{here['ddct']}", steps.log2),
            "app": Cell(row.app_log2, number=_CT, color=_APP_GREY), "note": Cell(" ".join(notes))}


# --- Summary --------------------------------------------------------------------------------------------------

def _summary_columns(several_runs: bool) -> list[Column]:
    return [Column("gene", "Gene"), *_run_column(several_runs), Column("condition", "Condition"), Column("against", "Compared with"), Column("n", "Cultures (n)", 9),
            Column("fold", "Fold change", 10), Column("low", "Fold change - 1 SD", 11), Column("high", "Fold change + 1 SD", 11),
            Column("log2", "log2 fold change", 10), Column("sd", "SD of log2 fold change", 11), Column("p", "p-value (from the app)", 11),
            Column("adjusted", "Adjusted p-value (from the app)", 13), Column("test", "Significance test"), Column("note", "Note", 60)]


def _p_value(value: float | None) -> Cell | None:
    return None if value is None else Cell(value, number="0.0000" if value >= .0001 else "0.00E+00", color=_APP_GREY)


def _summary_cells(row: SummaryRow, logs: list[float], number: int, at: dict[Any, str], source: str) -> dict[Any, Cell | None]:
    """logs are the log2 fold changes that the formulas read from source."""
    average = sum(logs) / len(logs) if logs else None
    sd = math.sqrt(sum((v - average) ** 2 for v in logs) / (len(logs) - 1)) if average is not None and len(logs) > 1 else None
    low, high = (2 ** (average - sd), 2 ** (average + sd)) if average is not None and sd is not None else (None, None)
    log2, spread, fold = f"{at['log2']}{number}", f"{at['sd']}{number}", None if average is None else 2 ** average
    return {"gene": Cell(row.gene), "run": Cell(row.run), "condition": Cell(row.condition), "against": Cell(row.against),
            "n": _formula(f"COUNT({source})", len(logs), "0"),
            "fold": _formula(f"2^{log2}", fold, _fold_format(fold)),
            "low": _formula(f"2^({log2}-{spread})", low, _fold_format(low)), "high": _formula(f"2^({log2}+{spread})", high, _fold_format(high)),
            "log2": _formula(f"AVERAGE({source})", average), "sd": _formula(f"STDEV({source})", sd),
            "p": _p_value(row.p_value), "adjusted": _p_value(row.adjusted_p_value), "test": Cell(row.test), "note": Cell(" ".join(row.notes))}


# --- the file -------------------------------------------------------------------------------------------------

class _Block(NamedTuple):
    """The cultures of one gene in one run, with their calculated steps."""
    result: Record
    run: str
    cultures: list[CultureRow]
    steps: list[Steps]


def _run_names(runs: list[Record]) -> dict[str, str]:
    """Runs can have the same name; here each gets a name that no other run has."""
    shared = Counter(run["name"] for run in runs)
    names: dict[str, str] = {}
    for run in runs:
        taken = {*shared, *names.values()}
        numbered = (f"{run['name']} ({number})" for number in count(1))
        names = {**names, run["id"]: run["name"] if shared[run["name"]] == 1 else next(name for name in numbered if name not in taken)}
    return names


def _blocks(export: Export) -> list[_Block]:
    names = _run_names(export.runs)
    places = list(names)
    results = sorted(export.results, key=lambda r: (natural(r["target_assay"]), places.index(r.get("run_id")) if r.get("run_id") in places else len(places)))
    found = [(result, names.get(result.get("run_id")) or result.get("run_id") or UNKNOWN) for result in results]
    return [_Block(result, run, rows, calculate(rows)) for result, run in found for rows in [culture_rows(result, export.records, run)]]


def _starts(genes: list[str]) -> list[bool]:
    return [index == 0 or gene != genes[index - 1] for index, gene in enumerate(genes)]


def _write_replicates(writer: _Writer, sheet: Any, cultures: list[CultureRow], steps: list[Steps], several_runs: bool) -> dict[Any, str]:
    """Writes the sheet and returns the letter of each column."""
    columns = _culture_columns(cultures, several_runs)
    at, row_of = _letters(columns), {(row.gene, row.run_id, row.culture): number for number, row in enumerate(cultures, start=2)}
    cells = [_culture_cells(row, step, number, at, row_of) for number, (row, step) in enumerate(zip(cultures, steps), start=2)]
    writer.table(sheet, columns, cells, _starts([row.gene for row in cultures]), [c.key for c in columns].index("culture") + 1)
    sheet.conditional_format(f"{at['fold']}2:{at['log2']}{len(cultures) + 1}", {
        "type": "formula", "criteria": f"=ABS(${at['log2']}2-${at['app']}2)>{TOLERANCE:f}", "format": writer.book.add_format({"bg_color": _CHANGED_FILL})})
    for key in ("ddct", "log2", "app"):
        _without_minus_zero(writer, sheet, at[key], len(cultures) + 1)
    _small_fold_changes(writer, sheet, [at["fold"]], len(cultures) + 1)
    return at


def _write_summary(writer: _Writer, sheet: Any, conditions: list[SummaryRow], cultures: list[CultureRow], steps: list[Steps], log2_letter: str, several_runs: bool) -> None:
    columns = _summary_columns(several_runs)
    at = _letters(columns)
    placed = {(row.gene, row.run_id, row.culture): (number, step.log2) for number, (row, step) in enumerate(zip(cultures, steps), start=2)}

    def cells(row: SummaryRow, number: int) -> dict[Any, Cell | None]:
        own = [placed[(row.gene, row.run_id, culture)] for culture in row.cultures]
        source = ",".join(f"Replicates!{area}" for area in _areas(log2_letter, [line for line, _ in own]).split(","))
        return _summary_cells(row, [value for _, value in own if value is not None], number, at, source)
    writer.table(sheet, columns, [cells(row, number) for number, row in enumerate(conditions, start=2)], _starts([row.gene for row in conditions]),
                 [c.key for c in columns].index("condition") + 1)
    _without_minus_zero(writer, sheet, at["log2"], len(conditions) + 1)
    _small_fold_changes(writer, sheet, [at[key] for key in ("fold", "low", "high")], len(conditions) + 1)
    sheet.autofilter(0, 0, len(conditions), len(columns) - 1)


def _write_settings(writer: _Writer, sheet: Any, lines: list[tuple[Line, Cell]]) -> None:
    for index, width in enumerate((3, 32, 110)):
        sheet.set_column(index, index, width)
    for number, (line, value) in enumerate(lines):
        if line.heading:
            for index, cell in enumerate((Cell(line.setting), None, None)):
                writer.put(sheet, number, index, cell, bold=True, top=1, top_color=_RULE)
        else:
            writer.put(sheet, number, 1, Cell(line.setting))
            writer.put(sheet, number, 2, value, align="left")
    sheet.fit_to_pages(1, 0)


def _check(cultures: list[CultureRow], steps: list[Steps], at: dict[Any, str]) -> tuple[Line, Cell]:
    """Counts the cultures whose fold change is no longer the one of the app."""
    last = len(cultures) + 1
    difference = f"Replicates!{at['log2']}2:{at['log2']}{last}-Replicates!{at['app']}2:{at['app']}{last}"
    found = sum(abs((step.log2 or 0) - (row.app_log2 or 0)) > TOLERANCE for row, step in zip(cultures, steps))
    return Line("Rows that differ from the app"), Cell(found, f"=SUMPRODUCT((ABS({difference})>{TOLERANCE:f})*1)", "0")


def _settings(export: Export, blocks: list[_Block]) -> list[Line]:
    names = _run_names(export.runs)
    with_results = {run: [block for block in blocks if block.result.get("run_id") == run] for run in dict.fromkeys([*names, *(b.result.get("run_id") for b in blocks)])}
    # Results of the first versions can lack their run: then no run can be called empty.
    show_empty = not export.from_history and all(run in names for run, own in with_results.items() if own)

    def lines(run: str, own: list[_Block]) -> list[Line]:
        if not own:
            return empty_run_lines(names[run]) if show_empty else []
        measured = [] if export.from_history else export.genes.get(run, [])
        return run_lines(own[0].run, [b.result for b in own], [row for b in own for row in b.cultures], export.records, export.revision, export.replaced, measured)
    return [line for run, own in with_results.items() for line in lines(run, own)]


def workbook_bytes(export: Export) -> bytes:
    """The .xlsx file for these results. Raises MissingPackage on an installation from before this export existed."""
    try:
        import xlsxwriter
    except ImportError as error:
        raise MissingPackage("Excel files need the XlsxWriter package, which is missing from this installation. "
                             "The window where the workbench runs shows the command that updates it.") from error
    blocks = _blocks(export)
    cultures, steps = [row for b in blocks for row in b.cultures], [step for b in blocks for step in b.steps]
    conditions = [row for b in blocks for row in summary_rows(b.result, b.cultures, b.steps, reasons_to_check(b.result, export.revision, export.replaced), export.splits)]
    several_runs = len({*(run["id"] for run in export.runs), *(b.result.get("run_id") for b in blocks)}) > 1
    output = BytesIO()
    with xlsxwriter.Workbook(output, {"in_memory": True}) as book:
        book.set_properties({"title": export.name, "comments": f"Created with the qPCR Analysis Workbench {export.version}"})
        writer = _Writer(book)
        summary, replicates, settings = (book.add_worksheet(name) for name in ("Summary", "Replicates", "Settings"))
        at = _write_replicates(writer, replicates, cultures, steps, several_runs)
        _write_summary(writer, summary, conditions, cultures, steps, at["log2"], several_runs)
        lines = [(line, Cell(line.value)) for line in [*_settings(export, blocks), *reading_lines()]]
        about = [(line, Cell(line.value)) for line in file_lines(export.name, export.files, export.version, export.exported_at, export.from_history)]
        _write_settings(writer, settings, [*about, _check(cultures, steps, at), *lines])
    return output.getvalue()
