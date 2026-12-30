"""The Excel export: live formulas that give the numbers of the app, and everything they rest on."""
from io import BytesIO
import json
import re

import numpy as np
import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook

import backend.app as api
from backend.qpcr_engine.calculations import summarize_results
from backend.qpcr_engine.confirmation import Reading, with_open_questions
from backend.qpcr_engine.excel_export import Export, MissingPackage, workbook_bytes
from backend.qpcr_engine.library import current_results
from backend.qpcr_engine.review import measurement_id

DELTA = {"25 nm p21": 4, "25nm scrmbl": 8, "CMV + DOX": 2, "CMV - DOX": 6}
OWN = {"25 nm p21": "25nm scrmbl", "25nm scrmbl": "25nm scrmbl", "CMV + DOX": "CMV - DOX", "CMV - DOX": "CMV - DOX"}
REFERENCES = {"gapdh": 18.13, "rpl32": 15.71}


# --- what Excel would calculate, without reading the values that were stored with the formulas --------------

_CELLS = re.compile(r"(?:(\w+)!)?\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?")
_FUNCTIONS = {"AVERAGE": lambda *a: np.nanmean(np.hstack(a)), "STDEV": lambda *a: np.nanstd(np.hstack(a), ddof=1),
              "COUNT": lambda *a: int(np.sum(~np.isnan(np.hstack(a)))), "ABS": np.abs, "SUMPRODUCT": np.sum}


class Sheets:
    """The formulas of a workbook, calculated with only the functions the export is meant to use."""

    def __init__(self, content: bytes):
        self.book = load_workbook(BytesIO(content))

    def value(self, sheet: str, cell: str):
        raw = self.book[sheet][cell].value
        if not (isinstance(raw, str) and self.book[sheet][cell].data_type == "f"):
            return raw
        blank_is_zero = raw.startswith("=SUMPRODUCT")

        def cells(match):
            name, first, top, last, bottom = match.groups()
            area = f"{first}{top}:{last or first}{bottom or top}"
            values = [self.value(name or sheet, c.coordinate) for row in self.book[name or sheet][area] for c in row]
            numbers = [v if isinstance(v, (int, float)) else 0 if blank_is_zero else np.nan for v in values]
            return f"np.array({numbers})" if last else repr(numbers[0])
        text = _CELLS.sub(cells, raw[1:]).replace("^", "**")
        return eval(text, {"np": np, "nan": np.nan, **_FUNCTIONS})  # noqa: S307 - formulas of our own export

    def rows(self, sheet: str) -> list[dict]:
        header, *rest = self.book[sheet].iter_rows()
        return [{h.value: self.value(sheet, c.coordinate) for h, c in zip(header, row)} for row in rest]


def stored(content: bytes, sheet: str) -> list[dict]:
    """The values a program sees that does not calculate, such as Excel's Protected View, R or pandas."""
    header, *rest = load_workbook(BytesIO(content), data_only=True)[sheet].iter_rows(values_only=True)
    return [dict(zip(header, row)) for row in rest]


def settings(content: bytes) -> dict[str, list[str]]:
    found: dict[str, list[str]] = {}
    for row in load_workbook(BytesIO(content), data_only=True)["Settings"].iter_rows(values_only=True):
        if row[1] is not None:
            found.setdefault(str(row[1]), []).append(str(row[2]))
    return found


# --- a run like a real one ------------------------------------------------------------------------------------

def records(run="R", delta=DELTA, target="LUC", references=REFERENCES, wells=4, missing=(), cultures=3):
    found, position = [], 0
    for condition, value in delta.items():
        for culture in range(1, cultures + 1):
            for gene, level in {target: 20 + value, **references}.items():
                for well in range(wells):
                    ct = None if (f"{condition}.{culture}", gene) in missing else round(level + culture * .137 + well * .031, 4)
                    found.append({"run_id": run, "sample": f"{condition}.{culture}", "assay": gene, "well": f"{chr(65 + position // 24)}{position % 24 + 1}",
                                  "row_number": position, "sheet": "S", "ct": ct, "status": "undetermined" if ct is None else "detected"})
                    position += 1
    return found


def calculate(rows, own=OWN, **changes):
    groups = {r["sample"]: r["sample"].rsplit(".", 1)[0] for r in rows}
    left_out = changes.get("excluded_samples", [])
    controls = {c: sorted(s for s in groups if groups[s] == o and s not in left_out) for c, o in own.items()}
    wells = {s: sorted({f"S!{r['well']}" for r in rows if r["sample"] == s}) for s in groups}
    settings = {"run_id": rows[0]["run_id"], "sample_groups": groups, "comparison_controls": controls, **changes}
    return {**summarize_results(rows, rows[0]["assay"], sorted({r["assay"] for r in rows} - {rows[0]["assay"]}), **settings),
            "context_revision": 0, "sample_wells": wells, "created_at": "2026-12-29T12:54:03+00:00"}


def export(results, rows, **changes):
    return workbook_bytes(Export(**{**dict(name="svh002", results=results, records=rows, runs=[{"id": r, "name": f"Run {r}"} for r in dict.fromkeys(x["run_id"] for x in rows)],
                                           files=["svh002.xls"], revision=0, splits=[], version="1.2.3", exported_at="2026-12-29T13:00:00+00:00"), **changes}))


def by_culture(rows):
    return {r["Culture"]: r for r in rows}


def test_the_formulas_give_every_fold_change_of_the_app():
    rows = records()
    result = calculate(rows)
    content = export([result], rows)
    calculated, shown = by_culture(Sheets(content).rows("Replicates")), by_culture(stored(content, "Replicates"))
    assert len(calculated) == 12
    for sample in result["samples"]:
        for found in (calculated[sample["sample"]], shown[sample["sample"]]):
            assert found["ΔCt"] == pytest.approx(sample["delta_ct"], abs=1e-9)
            assert found["Control ΔCt"] == pytest.approx(sample["baseline_delta_ct"], abs=1e-9)
            assert found["ΔΔCt"] == pytest.approx(sample["delta_delta_ct"], abs=1e-9)
            assert found["Fold change"] == pytest.approx(sample["fold_change"], rel=1e-9)
            assert found["log2 fold change"] == pytest.approx(sample["log2fc"], abs=1e-9)
    assert calculated["25 nm p21.1"]["Fold change"] == pytest.approx(16, rel=.2)


def test_every_step_from_ct_to_fold_change_is_a_formula():
    rows = records()
    sheet = load_workbook(BytesIO(export([calculate(rows)], rows)))["Replicates"]
    header = [c.value for c in sheet[1]]
    for name in ("LUC mean Ct", "Target mean Ct"):
        assert (name in header) == (name == "Target mean Ct")
    for name in ("Target mean Ct", "gapdh mean Ct", "rpl32 mean Ct", "Reference mean Ct", "ΔCt", "Control ΔCt", "ΔΔCt", "Fold change", "log2 fold change"):
        assert all(str(row[header.index(name)].value).startswith("=") for row in sheet.iter_rows(min_row=2)), name
    # The measured Ct values and the wells they came from are what everything rests on.
    first = by_culture(stored(export([calculate(rows)], rows), "Replicates"))["25 nm p21.1"]
    own = [r for r in rows if r["sample"] == "25 nm p21.1" and r["assay"] == "LUC"]
    assert [first[f"Target Ct {n}"] for n in range(1, 5)] == [r["ct"] for r in own]
    assert first["Target wells"] == ", ".join(r["well"] for r in own)
    assert first["Compared with"] == "25nm scrmbl"


def test_the_summary_describes_each_condition_as_the_chart_does():
    rows = records()
    result = calculate(rows, statistics_method="welch")
    content = export([result], rows)
    summary = {r["Condition"]: r for r in Sheets(content).rows("Summary")}
    # A control stands before what is compared with it, as in the charts.
    assert list(summary) == ["25nm scrmbl", "25 nm p21", "CMV - DOX", "CMV + DOX"]
    logs = [s["log2fc"] for s in result["samples"] if s["sample"].startswith("CMV + DOX")]
    found = summary["CMV + DOX"]
    assert found["Cultures (n)"] == 3 and found["Compared with"] == "CMV - DOX"
    assert found["log2 fold change"] == pytest.approx(np.mean(logs))
    assert found["Fold change"] == pytest.approx(2 ** np.mean(logs))
    assert found["SD of log2 fold change"] == pytest.approx(np.std(logs, ddof=1))
    assert found["Fold change - 1 SD"] == pytest.approx(2 ** (np.mean(logs) - np.std(logs, ddof=1)))
    assert found["Fold change + 1 SD"] == pytest.approx(2 ** (np.mean(logs) + np.std(logs, ddof=1)))
    assert summary["CMV - DOX"]["Compared with"] == "control" and summary["CMV - DOX"]["Fold change"] == pytest.approx(1)
    assert {r["Condition"]: r["Fold change"] for r in stored(content, "Summary")} == pytest.approx({c: r["Fold change"] for c, r in summary.items()})


def uneven_records():
    """Cultures that differ from each other, and not in the same way in every condition."""
    return [{**r, "ct": r["ct"] + (.2 * int(r["sample"][-1]) ** 2 + (.1 * int(r["sample"][-1]) if r["sample"] in ("CMV + DOX.1", "25 nm p21.3") else 0)
                                   if r["assay"] == "LUC" else 0)} for r in records()]


@pytest.mark.parametrize("method,name", [("welch", "Welch’s t-test on ΔCt, two-sided"), ("paired", "Paired t-test on ΔCt, two-sided, 3 pairs")])
def test_p_values_are_the_fixed_values_of_the_app(method, name):
    rows = uneven_records()
    result = calculate(rows, statistics_method=method)
    sheet = load_workbook(BytesIO(export([result], rows)))["Summary"]
    header = [c.value for c in sheet[1]]
    found = {row[header.index("Condition")].value: row for row in sheet.iter_rows(min_row=2)}
    for comparison in result["statistics"]["comparisons"]:
        row = found[comparison["condition"]]
        assert row[header.index("p-value (from the app)")].value == pytest.approx(comparison["p_value"])
        assert row[header.index("Adjusted p-value (from the app)")].value == pytest.approx(comparison["adjusted_p_value"])
        assert row[header.index("Significance test")].value == name
    assert found["CMV - DOX"][header.index("p-value (from the app)")].value is None


def test_a_p_value_that_waits_is_not_in_the_file():
    rows = uneven_records()
    result = with_open_questions(calculate(rows, statistics_method="paired"), Reading({}, [], {}))
    content = export([result], rows)
    found = next(r for r in stored(content, "Summary") if r["Condition"] == "CMV + DOX")
    assert found["p-value (from the app)"] is None and found["Adjusted p-value (from the app)"] is None
    assert found["Significance test"].startswith("No p-value yet: Confirm first")
    lines = settings(content)
    assert "No p-values yet" in lines["Significance test"][0] and "Replicates" not in lines
    confirmed = settings(export([calculate(rows, statistics_method="paired")], rows))
    assert "share a day, passage or donor" in confirmed["Replicates"][0]


def test_titles_wells_and_ones_are_readable():
    rows = records()
    book = load_workbook(BytesIO(export([calculate(rows)], rows)))
    for sheet in (book["Summary"], book["Replicates"]):
        assert all(cell.alignment.wrap_text for cell in sheet[1])
    replicates, summary = book["Replicates"], book["Summary"]
    wells = next(cell for cell in replicates[1] if cell.value == "Target wells")
    longest = max(len(row[wells.column - 1].value) for row in replicates.iter_rows(min_row=2))
    assert replicates.column_dimensions[wells.column_letter].width > longest
    # A control is 1.00 in every row, although rounding makes one of them 0.9999999999999999.
    fold = next(cell for cell in summary[1] if cell.value == "Fold change").column - 1
    assert {row[fold].number_format for row in summary.iter_rows(min_row=2) if row[2].value == "control"} == {"[>=100]0;[>=10]0.0;0.00"}


def test_without_a_test_the_file_says_why():
    rows = records()
    summary = {r["Condition"]: r for r in stored(export([calculate(rows)], rows), "Summary")}
    assert summary["CMV + DOX"]["p-value (from the app)"] is None
    assert summary["CMV + DOX"]["Significance test"] == "Not tested: no significance test was chosen."


def test_changing_a_ct_in_the_file_changes_the_result_and_is_reported():
    rows = records()
    sheets = Sheets(export([calculate(rows)], rows))
    check = next(row for row in sheets.book["Settings"].iter_rows() if row[1].value == "Rows that differ from the app")
    assert sheets.value("Settings", check[2].coordinate) == 0
    header = [c.value for c in sheets.book["Replicates"][1]]
    control = next(row for row in sheets.book["Replicates"].iter_rows(min_row=2) if row[header.index("Culture")].value == "CMV - DOX.1")
    before = by_culture(sheets.rows("Replicates"))["CMV + DOX.2"]["log2 fold change"]
    control[header.index("Target Ct 1")].value += 1.2
    # One of four wells of one of three control cultures: 1.2 / 4 / 3 = 0.1 cycle.
    assert by_culture(sheets.rows("Replicates"))["CMV + DOX.2"]["log2 fold change"] == pytest.approx(before + .1)
    assert sheets.value("Settings", check[2].coordinate) == 6


def test_a_culture_without_a_ct_is_blank_with_the_reason():
    rows = records(missing=[("CMV + DOX.2", "LUC")])
    content = export([calculate(rows)], rows)
    found = by_culture(Sheets(content).rows("Replicates"))["CMV + DOX.2"]
    assert found["ΔCt"] is None and found["Fold change"] is None
    assert "No usable Ct for LUC" in found["Note"] and "no Ct" in found["Note"]
    assert found["Reference mean Ct"] is not None
    summary = {r["Condition"]: r for r in Sheets(content).rows("Summary")}["CMV + DOX"]
    assert summary["Cultures (n)"] == 2 and "1 of 3 cultures has no fold change" in summary["Note"]
    assert not [c for sheet in load_workbook(BytesIO(content), data_only=True) for row in sheet.iter_rows(values_only=True) for c in row if str(c).startswith("#")]


def test_a_control_that_fails_leaves_its_conditions_blank_and_the_others_calculated():
    rows = records(missing=[(f"CMV - DOX.{n}", "LUC") for n in (1, 2, 3)])
    found = by_culture(Sheets(export([calculate(rows)], rows)).rows("Replicates"))
    assert found["CMV + DOX.1"]["ΔCt"] is not None and found["CMV + DOX.1"]["Fold change"] is None
    assert "LUC was not detected in control sample(s)" in found["CMV + DOX.1"]["Note"]
    assert found["25 nm p21.1"]["Fold change"] is not None


def test_what_was_left_out_is_not_used_and_is_named_with_its_reason():
    rows = records()
    well = next(r for r in rows if r["sample"] == "CMV + DOX.1" and r["assay"] == "LUC")
    result = {**calculate(rows, excluded_measurements={measurement_id(well): "pipetting error"}, excluded_samples=["CMV + DOX.3"]),
              "exclusion_reasons": {"CMV + DOX.3": "contaminated culture"}}
    content = export([result], rows)
    found = by_culture(Sheets(content).rows("Replicates"))
    assert "CMV + DOX.3" not in found
    assert found["CMV + DOX.1"]["Target Ct 4"] is None and well["well"] not in found["CMV + DOX.1"]["Target wells"].split(", ")
    assert f"Left out: {well['well']} (LUC {well['ct']:.2f}): pipetting error" in found["CMV + DOX.1"]["Note"]
    lines = settings(content)
    assert lines["Culture left out"] == ["CMV + DOX.3: contaminated culture"]
    assert lines["qPCR well left out"] == [f"{well['well']} (CMV + DOX.1, LUC, Ct {well['ct']:.2f}): pipetting error"]


def test_a_gene_first_detected_later_has_no_fold_change_before_that():
    delta = {f"Day {day}": value for day, value in [(0, 5), (3, 4), (7, 2)]}
    rows = records(delta=delta, missing=[(f"Day 0.{n}", "LUC") for n in (1, 2, 3)])
    times = {f"Day {day}.{n}": {"series": "", "timepoint": day, "time_unit": "day"} for day in (0, 3, 7) for n in (1, 2, 3)}
    groups = {name: name[:-2] for name in times}
    result = {**summarize_results(rows, "LUC", list(REFERENCES), run_id="R", baseline_samples=[f"Day 0.{n}" for n in (1, 2, 3)],
                                  sample_groups=groups, sample_metadata=times), "context_revision": 0}
    content = export([result], rows)
    summary = {r["Condition"]: r for r in Sheets(content).rows("Summary")}
    assert summary["Day 3"]["Fold change"] == pytest.approx(1) and summary["Day 7"]["Compared with"] == "Day 3"
    assert summary["Day 0"]["Fold change"] is None and summary["Day 0"]["Cultures (n)"] == 0
    # It is compared with nothing, and neither sheet may suggest that it is.
    assert summary["Day 0"]["Compared with"] is None
    assert settings(content)["Control"] == ["Day 7: compared with Day 3"]
    assert "first time point where it was detected" in summary["Day 7"]["Note"]


def test_genes_and_runs_with_their_own_reference_genes_share_one_file():
    first, second = records(), records(run="Q", target="CDKN1A", references={"actb": 17.4}, wells=3)
    content = export([calculate(first), calculate(second)], [*first, *second])
    rows = Sheets(content).rows("Replicates")
    assert [(r["Gene"], r["Run"]) for r in rows[::12]] == [("CDKN1A", "Run Q"), ("LUC", "Run R")]
    assert rows[0]["actb mean Ct"] is not None and rows[0]["gapdh mean Ct"] is None
    assert rows[0]["Reference mean Ct"] == rows[0]["actb mean Ct"]
    assert all(r["Fold change"] is not None for r in rows)
    # The run is only worth a column when there are several.
    assert "Run" not in Sheets(export([calculate(first)], first)).rows("Summary")[0]


def test_names_that_look_like_formulas_stay_text():
    name = '=HYPERLINK("http://x")'
    rows = records(delta={name: 2, "@control": 5})
    content = export([calculate(rows, own={name: "@control", "@control": "@control"})], rows, name="=1+1")
    cell = next(c for row in load_workbook(BytesIO(content))["Replicates"].iter_rows() for c in row if str(c.value) == f"{name}.1")
    assert cell.data_type == "s" and cell.hyperlink is None
    assert settings(content)["Experiment"] == ["=1+1"]


def test_a_control_that_uses_part_of_its_cultures_says_so():
    rows = records()
    groups = {r["sample"]: r["sample"][:-2] for r in rows}
    part = ["CMV - DOX.1", "CMV - DOX.2"]
    controls = {c: part if o == "CMV - DOX" else [f"{o}.{n}" for n in (1, 2, 3)] for c, o in OWN.items()}
    result = calculate(rows, comparison_controls=controls, sample_groups=groups)
    content = export([result], rows)
    summary = {r["Condition"]: r for r in stored(content, "Summary")}
    assert summary["CMV + DOX"]["Compared with"] == "CMV - DOX (2 of 3 cultures)"
    assert summary["CMV - DOX"]["Compared with"] == "control (2 of 3 cultures)"
    assert "CMV + DOX is compared with 2 of the 3 cultures of CMV - DOX." in settings(content)["To check"]


def test_numbers_that_no_longer_fit_the_experiment_are_marked():
    rows = records()
    split = {"run_id": "R", "plate": None, "sample": "CMV + DOX", "cultures": 3, "wells_per_culture": 4, "confirmed": False,
             "wells": {r["well"]: r["sample"] for r in rows if r["sample"].startswith("CMV + DOX")}}
    content = export([calculate(rows)], rows, revision=1, splits=[split])
    notes = {r["Condition"]: r["Note"] for r in stored(content, "Summary")}
    assert "Out of date" in notes["25 nm p21"] and "not confirmed" not in notes["25 nm p21"]
    assert "3 cultures × 4 qPCR wells is assumed, not confirmed" in notes["CMV + DOX"]
    assert any("Out of date" in line and "Recalculate" in line for line in settings(content)["Status"])
    confirmed = export([calculate(rows)], rows, splits=[{**split, "confirmed": True}])
    assert not any(r["Note"] for r in stored(confirmed, "Summary"))


def test_a_result_that_the_steps_do_not_give_is_flagged():
    rows = records()
    result = calculate(rows)
    older = {**result, "samples": [{**s, "fold_change": s["fold_change"] * 1.1, "log2fc": s["log2fc"] + np.log2(1.1)} if s["sample"] == "CMV + DOX.1" else s for s in result["samples"]]}
    content = export([older], rows)
    assert "do not give the fold change of the app" in by_culture(stored(content, "Replicates"))["CMV + DOX.1"]["Note"]
    assert settings(content)["Rows that differ from the app"] == ["1"]


def test_wells_are_not_named_when_they_are_no_longer_known():
    rows = records()
    result = {**calculate(rows), "sample_wells": {f"{c}.{n}": [f"?!{c}.{n}"] for c in DELTA for n in (1, 2, 3)}}
    found = by_culture(Sheets(export([result], rows)).rows("Replicates"))["CMV + DOX.1"]
    assert found["Target wells"] == "not recorded" and found["Fold change"] is not None


def test_settings_tell_how_the_numbers_were_made():
    rows = records()
    result = {**calculate(rows), "batch_errors": [{"target_assay": "IL6", "reason": "IL6 was not detected."}],
              "experiment_design": {"design_type": "independent", "experimental_unit": "culture", "time_origin": "", "confirmed": True}}
    lines = settings(export([result], rows))
    assert lines["Reference genes"] == ["gapdh, rpl32"]
    assert "CMV + DOX: compared with CMV - DOX" in lines["Control"]
    assert lines["Gene without a result"] == ["IL6: IL6 was not detected."]
    assert lines["Workbench version"] == ["1.2.3"] and lines["Source files"] == ["svh002.xls"]
    assert any("100%" in line for line in lines["Amplification efficiency"])
    assert "Fold change" in lines


def test_runs_with_clashing_names_keep_their_own_numbers():
    runs = {"R1": ("A", 1), "R2": ("A", 3), "R3": ("A (2)", 0)}
    rows = {run: records(run=run, delta={"Drug": value, "Mock": 6}) for run, (_, value) in runs.items()}
    results = [calculate(own, own={"Drug": "Mock", "Mock": "Mock"}) for own in rows.values()]
    content = export(results, [r for own in rows.values() for r in own], runs=[{"id": run, "name": name} for run, (name, _) in runs.items()])
    found = [r for r in Sheets(content).rows("Summary") if r["Condition"] == "Drug"]
    assert len({r["Run"] for r in found}) == 3 and "A (2)" in {r["Run"] for r in found}
    assert [r["Fold change"] for r in found] == pytest.approx([2 ** 5, 2 ** 3, 2 ** 6])
    assert [r["Fold change"] for r in stored(content, "Summary") if r["Condition"] == "Drug"] == pytest.approx([2 ** 5, 2 ** 3, 2 ** 6])


def test_a_replaced_calculation_says_so():
    rows = records()
    content = export([calculate(rows)], rows, from_history=True, replaced=frozenset({("R", "LUC")}))
    assert all("Earlier calculation" in r["Note"] for r in stored(content, "Summary"))
    assert "Earlier calculation" in settings(content)["Status"][0] and "Up to date" not in settings(content)["Status"][0]
    assert "One calculation from History" in settings(content)["Contents"][0]
    assert "current results" in settings(export([calculate(rows)], rows))["Contents"][0]


def test_each_calculation_keeps_its_own_correction_and_time():
    first, second = records(), records(target="IL6")
    rows = [*first, *(r for r in second if r["assay"] == "IL6")]

    def saved(own, batch, corrected, minute):
        result = calculate(own, statistics_method="welch")
        return {**result, "batch_id": batch, "created_at": f"2026-12-29T12:{minute}:03+00:00", "statistics": {**result["statistics"], "corrected_comparison_count": corrected}}
    lines = settings(export([saved(first, "b1", 4, 10), saved(second, "b2", 2, 20)], rows))
    assert len(lines["Significance test"]) == 2
    assert any(line.startswith("LUC: ") and "for 4 comparisons" in line for line in lines["Significance test"])
    assert any(line.startswith("IL6: ") and "for 2 comparisons" in line for line in lines["Significance test"])
    assert sorted(lines["Calculated"]) == ["IL6: 2026-12-29 12:20 UTC", "LUC: 2026-12-29 12:10 UTC"]
    # Two separate corrections stay two, also when they count as many comparisons.
    alike = settings(export([saved(first, "b1", 1, 10), saved(second, "b2", 1, 10)], rows))["Significance test"]
    assert sorted(line[:5] for line in alike) == ["IL6: ", "LUC: "] and all("for 1 comparison." in line for line in alike)
    together = settings(export([saved(first, "b1", 4, 10), saved(second, "b1", 4, 10)], rows))
    assert len(together["Significance test"]) == 1 and together["Calculated"] == ["2026-12-29 12:10 UTC"]


def test_the_correction_is_described_as_it_was_done():
    rows = records()
    result = calculate(rows, statistics_method="welch")

    def test_line(**counts):
        kept = {k: v for k, v in result["statistics"].items() if k != "corrected_comparison_count"}
        return settings(export([{**result, "statistics": {**kept, **counts}}], rows))["Significance test"][0]
    # Results of earlier versions were corrected for the untested comparisons as well.
    assert "for 8 comparisons" in test_line(batch_planned_comparison_count=8)
    assert "for 2 comparisons" in test_line(batch_planned_comparison_count=8, corrected_comparison_count=2)
    assert "No comparison could be tested" in test_line(batch_planned_comparison_count=8, corrected_comparison_count=0)


def test_the_summary_also_says_that_the_app_has_another_number():
    rows = records()
    result = calculate(rows)
    older = {**result, "samples": [{**s, "fold_change": s["fold_change"] * 1.5, "log2fc": s["log2fc"] + np.log2(1.5)} if s["sample"].startswith("CMV + DOX") else s for s in result["samples"]]}
    notes = {r["Condition"]: r["Note"] for r in stored(export([older], rows), "Summary")}
    assert "3 of 3 cultures have another fold change in the app" in notes["CMV + DOX"]
    assert notes["25 nm p21"] is None


def test_what_is_not_in_the_file_is_named():
    rows, other = records(), records(run="Q")
    content = export([calculate(rows)], [*rows, *other], genes={"R": ["IL6", "LUC", "gapdh", "rpl32"], "Q": ["LUC"]})
    lines = settings(content)
    assert lines["Gene without a result"] == ["IL6: not calculated with the current settings of this run."]
    assert any("No results" in line for line in lines["Status"])
    # With another run in the experiment, the file says which one these numbers are from.
    assert {r["Run"] for r in stored(content, "Summary")} == {"Run R"}
    assert "Gene without a result" not in settings(export([calculate(rows)], rows, genes={"R": ["IL6", "LUC"]}, from_history=True))


def test_only_the_cultures_of_a_split_are_called_assumed():
    rows = records()
    moved = next(r["well"] for r in rows if r["sample"] == "CMV + DOX.1")
    now = [{**r, "sample": "CMV - DOX.1"} if r["well"] == moved else r for r in rows]
    split = {"run_id": "R", "plate": None, "sample": "CMV + DOX", "cultures": 3, "wells_per_culture": 4, "confirmed": False, "edited": True,
             "wells": {r["well"]: n["sample"] for r, n in zip(rows, now) if r["sample"].startswith("CMV + DOX")}}
    notes = {r["Condition"]: r["Note"] for r in stored(export([calculate(now)], now, splits=[split]), "Summary")}
    assert notes["CMV - DOX"] is None
    assert "3 cultures, edited well by well, are not confirmed yet." in notes["CMV + DOX"] and "×" not in notes["CMV + DOX"]
    # The control has a split of its own: only that one says whether its cultures are confirmed.
    control = {**split, "sample": "CMV - DOX", "confirmed": True, "edited": False, "wells": {r["well"]: r["sample"] for r in rows if r["sample"].startswith("CMV - DOX")}}
    for splits in ([split, control], [control, split]):
        notes = {r["Condition"]: r["Note"] for r in stored(export([calculate(now)], now, splits=splits), "Summary")}
        assert notes["CMV - DOX"] is None and "edited well by well" in notes["CMV + DOX"]


def test_the_format_of_a_fold_change_fits_the_value_after_a_change():
    rows = records(delta={**DELTA, "25 nm p21": 0})
    book = load_workbook(BytesIO(export([calculate(rows)], rows)))
    for sheet in (book["Replicates"], book["Summary"]):
        fold = next(cell for cell in sheet[1] if cell.value == "Fold change").column - 1
        large = next(row[fold] for row in sheet.iter_rows(min_row=2) if any(str(cell.value).startswith("25 nm p21") for cell in row))
        # 256 is shown as 256, and as 1.41 when a changed Ct makes it so.
        assert large.number_format == "[>=100]0;[>=10]0.0;0.00"
        # Below 0.01 two decimals would show 0.00, so a rule takes over.
        rules = [rule for area in sheet.conditional_formatting if large.coordinate in area.sqref for rule in area.rules if rule.dxf.numFmt]
        assert [(rule.operator, rule.formula, rule.dxf.numFmt.formatCode) for rule in rules] == [("lessThan", ["0.01"], "0.00E+00")]


def test_an_older_result_says_why_it_needs_another_look():
    rows = records(delta={"Drug 10 nM": 3, "Drug 50 nM": 2, "Mock 10 nM": 6})
    result = calculate(rows, own={c: "Mock 10 nM" for c in ("Drug 10 nM", "Drug 50 nM", "Mock 10 nM")})
    pooled = {**{k: v for k, v in result.items() if k != "baseline_matching"}, "effective_baseline_samples": [f"Mock 10 nM.{n}" for n in (1, 2, 3)]}
    note = stored(export([pooled], rows), "Summary")[0]["Note"]
    assert "did not match each dose with its own control" in note and "changed after" not in note
    unrecorded = {k: v for k, v in calculate(rows, own={c: c for c in ("Drug 10 nM", "Drug 50 nM", "Mock 10 nM")}).items() if k != "context_revision"}
    note = stored(export([unrecorded], rows), "Summary")[0]["Note"]
    assert "did not record" in note and "changed after" not in note


def test_wells_without_a_sample_belong_to_no_culture():
    rows = [{**r, "sample": r["sample"].replace("CMV + DOX", "None")} for r in records()]
    own = {**{c: o for c, o in OWN.items() if c != "CMV + DOX"}, "None": "CMV - DOX"}
    result = calculate(rows, own=own)
    result = {**result, "sample_wells": {("None" if s == "None.1" else s): w for s, w in result["sample_wells"].items()},
              "samples": [{**s, "sample": "None"} if s["sample"] == "None.1" else s for s in result["samples"]],
              "sample_groups": {("None" if s == "None.1" else s): g for s, g in result["sample_groups"].items()}}
    unnamed = {**rows[0], "well": "P24", "row_number": 999, "sample": "unnamed", "ct": None, "status": "undetermined"}
    assert by_culture(stored(export([result], [*rows, unnamed]), "Replicates"))["None"]["Note"] is None


def test_a_gene_called_target_keeps_its_own_columns():
    rows = records(references={"Target": 18.1, "Reference": 16.2})
    header = [c.value for c in load_workbook(BytesIO(export([calculate(rows)], rows)))["Replicates"][1]]
    assert len(header) == len(set(header)) and "Target (gene) mean Ct" in header


def test_cultures_without_a_condition_are_named():
    rows = records()
    result = calculate(rows)
    result = {**result, "sample_groups": {s: g for s, g in result["sample_groups"].items() if g != "CMV + DOX"}}
    content = export([result], rows)
    assert "CMV + DOX" not in {r["Condition"] for r in stored(content, "Summary")}
    assert settings(content)["Not in the Summary"] == ["CMV + DOX.1, CMV + DOX.2, CMV + DOX.3: no condition was set."]


def test_a_whole_culture_can_be_left_out_in_the_file():
    rows = records()
    content = export([calculate(rows)], rows)
    sheets = Sheets(content)
    header = [c.value for c in sheets.book["Replicates"][1]]
    control = next(row for row in sheets.book["Replicates"].iter_rows(min_row=2) if row[header.index("Culture")].value == "CMV - DOX.1")
    # As "How to read this file" says: clear its cells from ΔCt to log2 fold change.
    for cell in control[header.index("ΔCt"):header.index("log2 fold change") + 1]:
        cell.value = None
    found = by_culture(sheets.rows("Replicates"))
    left = calculate(rows, excluded_samples=["CMV - DOX.1"])
    expected = {s["sample"]: s["fold_change"] for s in left["samples"]}
    assert found["CMV + DOX.2"]["Fold change"] == pytest.approx(expected["CMV + DOX.2"])
    summary = {r["Condition"]: r for r in sheets.rows("Summary")}
    assert summary["CMV - DOX"]["Cultures (n)"] == 2
    assert "ΔCt to log2 fold change" in settings(content)["Leaving out a culture"][0]


def test_the_newest_settings_of_each_run_decide_what_is_current():
    def saved(run, gene, day, profile):
        return {"run_id": run, "target_assay": gene, "created_at": f"2026-12-{day:02}", "profile_id": profile, "samples": []}
    old, new, again, other = saved("R", "A", 1, "p1"), saved("R", "A", 3, "p2"), saved("R", "B", 2, "p2"), saved("Q", "A", 1, "p1")
    assert current_results([old, new, again, other, saved("R", "C", 1, "p1")]) == [new, again, other]


# --- through the API ------------------------------------------------------------------------------------------

@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "DB_PATH", tmp_path / "qpcr.db")
    monkeypatch.setattr(api, "UPLOAD_DIR", tmp_path)
    api.init_db()
    return TestClient(api.app)


@pytest.fixture()
def uploaded(client):
    text = "Well,Sample Name,Target Name,CT\n" + "\n".join(f"{r['well']},{r['sample']},{r['assay']},{r['ct']}" for r in records(delta={"Drug": 3, "Mock": 6}))
    project = client.post("/api/projects", json={"name": "P"}).json()["id"]
    created = client.post(f"/api/projects/{project}/upload", files={"files": ("x.csv", text.encode(), "text/csv")}).json()
    return f"/api/projects/{project}/experiments/{created['id']}"


def analyse(client, path, **changes):
    experiment = client.get(path).json()
    mock = [f"Mock.{n}" for n in (1, 2, 3)]
    payload = {"target_assays": ["LUC"], "reference_assays": ["gapdh", "rpl32"], "run_id": experiment["parsed_summary"]["runs"][0]["id"],
               "sample_groups": {r["sample"]: r["sample"][:-2] for r in experiment["raw_records"]}, "comparison_controls": {"Drug": mock, "Mock": mock}, **changes}
    saved = client.post(path + "/analyze-batch", json=payload)
    assert saved.status_code == 200, saved.text
    return saved.json()


def test_the_download_holds_the_current_results_of_the_experiment(client, uploaded):
    refused = client.get(uploaded + "/export.xlsx")
    assert refused.status_code == 409 and "Calculate" in refused.json()["detail"]
    result = analyse(client, uploaded)["results"][0]
    client.patch(uploaded, json={"name": "ΔCt “α/β” test.xls"})
    answer = client.get(uploaded + "/export.xlsx")
    assert answer.status_code == 200 and "spreadsheetml" in answer.headers["content-type"]
    assert "filename*=UTF-8''%CE%94Ct" in answer.headers["content-disposition"] and "/" not in answer.headers["content-disposition"].split("''")[1]
    found = by_culture(Sheets(answer.content).rows("Replicates"))
    assert {n: r["Fold change"] for n, r in found.items()} == pytest.approx({s["sample"]: s["fold_change"] for s in result["samples"]})
    assert found["Drug.1"]["Target wells"].count(",") == 3


def test_a_calculation_from_history_can_be_downloaded(client, uploaded):
    first = analyse(client, uploaded, reference_assays=["gapdh"])
    analyse(client, uploaded)
    header = Sheets(client.get(uploaded + "/export.xlsx").content).rows("Replicates")[0]
    assert "rpl32 mean Ct" in header
    assert "Up to date" in settings(client.get(uploaded + "/export.xlsx").content)["Status"][0]
    for key in (first["batch_id"], first["results"][0]["analysis_id"]):
        older = client.get(uploaded + "/export.xlsx", params={"calculation": key})
        assert "rpl32 mean Ct" not in Sheets(older.content).rows("Replicates")[0]
        assert "Earlier calculation" in settings(older.content)["Status"][0]
    assert client.get(uploaded + "/export.xlsx", params={"calculation": "nope"}).status_code == 404


def test_a_calculation_of_the_first_versions_can_be_downloaded(client, uploaded):
    saved = analyse(client, uploaded)["results"][0]
    legacy = {k: v for k, v in saved.items() if k not in ("analysis_id", "batch_id", "created_at")}
    with api.get_db() as conn:
        conn.execute("INSERT INTO analysis_versions VALUES (?, ?, ?, ?, ?)", ("old-1", uploaded.rsplit("/", 1)[1], "2025-01-02T03:04:05+00:00", "{}", json.dumps(legacy)))
    answer = client.get(uploaded + "/export.xlsx", params={"calculation": "old-1"})
    assert answer.status_code == 200
    # The row only has the time of the upgrade that saved it, not of the calculation.
    assert settings(answer.content)["Calculated"] == ["unknown"]


def test_a_result_without_its_run_can_be_exported():
    rows = records()
    content = export([{k: v for k, v in calculate(rows).items() if k != "run_id"}], rows)
    assert by_culture(Sheets(content).rows("Replicates"))["CMV + DOX.1"]["Fold change"] is not None
    headings = [row[0] for row in load_workbook(BytesIO(content))["Settings"].iter_rows(values_only=True) if row[0]]
    # Its run may be the one in the experiment, so that one is not called empty.
    assert "Run: not recorded" in headings and "Run: Run R" not in headings


def test_genes_that_were_not_calculated_are_named(client, uploaded):
    analyse(client, uploaded, reference_assays=["gapdh"])
    lines = settings(client.get(uploaded + "/export.xlsx").content)
    assert lines["Gene without a result"] == ["rpl32: not calculated with the current settings of this run."]


def test_a_missing_package_is_explained(client, uploaded, monkeypatch):
    analyse(client, uploaded)

    def without_package(_export):
        raise MissingPackage("Excel files need the XlsxWriter package.")
    monkeypatch.setattr(api, "workbook_bytes", without_package)
    answer = client.get(uploaded + "/export.xlsx")
    assert answer.status_code == 503 and "XlsxWriter" in answer.json()["detail"]


def test_other_downloads_accept_any_experiment_name(client, uploaded):
    analyse(client, uploaded)
    client.patch(uploaded, json={"name": 'ΔCt "test"'})
    for kind in ("csv", "svg"):
        answer = client.get(f"{uploaded}/export.{kind}")
        assert answer.status_code == 200 and json.dumps(answer.headers["content-disposition"])
