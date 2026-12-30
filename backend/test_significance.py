"""Welch's and the paired t-test agree with SciPy, and a p-value waits until the replicates are confirmed."""
import io
import math

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from scipy import stats

import backend.app as api
from backend.qpcr_engine.calculations import summarize_results
from backend.qpcr_engine.confirmation import Reading, waiting_reason, with_open_questions
from backend.qpcr_engine.significance import Culture, method_for, paired_test, welch_test

TREATED, CONTROL = [6.1, 5.4, 6.3], [8.0, 7.1, 8.4]


def cultures(values, name, replicates=None, units=None):
    return [Culture(f"{name}.{i + 1}", v, (replicates or "123456789")[i], (units or [""] * 9)[i]) for i, v in enumerate(values)]


def test_the_answer_about_replicates_decides_the_test():
    assert [method_for(design) for design in ("unknown", "independent", "paired", "none", "blocked", "repeated")] == \
        ["welch", "welch", "paired", "descriptive", "descriptive", "descriptive"]


def test_welch_agrees_with_scipy():
    found, expected = welch_test(cultures(TREATED, "p21"), cultures(CONTROL, "scr")), stats.ttest_ind(TREATED, CONTROL, equal_var=False)
    assert found["status"] == "tested" and math.isclose(found["p_value"], expected.pvalue) and math.isclose(found["df"], expected.df)
    assert math.isclose(found["delta_ct_difference"], sum(TREATED) / 3 - sum(CONTROL) / 3)
    assert found["delta_ct_ci"] == pytest.approx(list(expected.confidence_interval(0.95)))


def test_the_paired_test_agrees_with_scipy_and_names_its_pairs():
    # In another order: cultures are matched by replicate, never by their place in the list.
    found = paired_test(cultures(TREATED, "p21"), list(reversed(cultures(CONTROL, "scr"))))
    expected = stats.ttest_rel(TREATED, CONTROL)
    assert found["status"] == "tested" and math.isclose(found["p_value"], expected.pvalue) and found["df"] == 2
    assert found["delta_ct_ci"] == pytest.approx(list(expected.confidence_interval(0.95)))
    assert found["pairs"] == [["p21.1", "scr.1"], ["p21.2", "scr.2"], ["p21.3", "scr.3"]] and found["unpaired"] == []
    assert found["difference_normality"]["status"] == "assessed"


def test_cultures_without_a_partner_are_left_out_of_the_paired_test_and_named():
    found = paired_test(cultures(TREATED, "p21"), cultures(CONTROL[:2], "scr"))
    assert found["pairs"] == [["p21.1", "scr.1"], ["p21.2", "scr.2"]] and found["unpaired"] == ["p21.3"]
    assert math.isclose(found["p_value"], stats.ttest_rel(TREATED[:2], CONTROL[:2]).pvalue) and "p21.3 has no partner" in found["reason"]


def test_a_biological_unit_that_was_filled_in_decides_the_pairs():
    found = paired_test(cultures(TREATED, "p21", units=["donor A", "donor B", "donor C"]), cultures(CONTROL, "scr", units=["donor C", "donor A", "donor B"]))
    assert found["pairs"] == [["p21.1", "scr.2"], ["p21.2", "scr.3"], ["p21.3", "scr.1"]]


@pytest.mark.parametrize("own,controls,reason", [
    (cultures(TREATED[:1], "p21"), cultures(CONTROL, "scr"), "two pairs"),
    (cultures(TREATED, "p21", "111"), cultures(CONTROL, "scr"), "replicate 1 more than once"),
    (cultures(TREATED, "p21"), cultures(CONTROL, "scr", "abc"), "two pairs"),
    (cultures(TREATED, "p21", ["", "", ""]), cultures(CONTROL, "scr"), "without a replicate number"),
    (cultures([5, 6, 7], "p21"), cultures([7, 8, 9], "scr"), "no variation"),
])
def test_a_paired_test_that_cannot_be_done_says_why(own, controls, reason):
    found = paired_test(own, controls)
    assert found["status"] == "not_tested" and reason in found["reason"] and "p_value" not in found


@pytest.mark.parametrize("own,controls,reason", [
    (cultures(TREATED[:1], "p21"), cultures(CONTROL, "scr"), "At least two complete cultures"),
    (cultures([5, 5], "p21"), cultures([7, 7], "scr"), "no variation"),
    (cultures(TREATED, "p21", units=["d1", "d1", "d2"]), cultures(CONTROL, "scr"), "share biological unit d1"),
    (cultures(TREATED, "p21", units=["d1", "d2", "d3"]), cultures(CONTROL, "scr", units=["d1", "d2", "d3"]), "share biological units d1, d2 and d3"),
])
def test_a_welch_test_that_cannot_be_done_says_why(own, controls, reason):
    found = welch_test(own, controls)
    assert found["status"] == "not_tested" and reason in found["reason"]


def records(conditions=("p21", "scr"), replicates=3):
    level, own = {"p21": 5, "scr": 8, "other": 7}, {"p21": .1, "scr": 0, "other": -.05}
    return [{"run_id": "R", "sample": f"{c}.{n}", "assay": assay, "well": f"{c}{n}{assay}", "row_number": 0, "sheet": "S", "status": "detected",
             "ct": 18 + (level[c] + n * n * .3 + n * own[c] if assay == "T" else 0)} for c in conditions for n in range(1, replicates + 1) for assay in ("T", "REF")]


def calculate(method, conditions=("p21", "scr")):
    groups = {f"{c}.{n}": c for c in conditions for n in (1, 2, 3)}
    scr = [f"scr.{n}" for n in (1, 2, 3)]
    return summarize_results(records(conditions), "T", ["REF"], run_id="R", sample_groups=groups, comparison_controls=dict.fromkeys(conditions, scr), statistics_method=method)


def test_both_tests_read_a_biological_unit_the_same_way():
    own, controls = cultures([1, 1.4, 1.1], "t", units=["Donor A", "Donor B", "Donor C"]), cultures([4, 4.6, 4.3], "c", units=["donor a", "donor b ", "donor c"])
    assert "share biological units Donor A, Donor B and Donor C" in welch_test(own, controls)["reason"]
    assert len(paired_test(own, controls)["pairs"]) == 3


def test_a_calculation_uses_the_chosen_test_and_corrects_all_comparisons():
    results = {method: calculate(method, ("p21", "other", "scr"))["statistics"] for method in ("welch", "paired")}
    for method, statistics in results.items():
        raw = [c["p_value"] for c in statistics["comparisons"]]
        assert statistics["method"] == method and [c["status"] for c in statistics["comparisons"]] == ["tested", "tested"]
        assert min(c["adjusted_p_value"] for c in statistics["comparisons"]) == pytest.approx(min(raw) * 2)
    # The cultures of one replicate move together, so pairing sees the effect more clearly.
    assert results["paired"]["comparisons"][0]["p_value"] < results["welch"]["comparisons"][0]["p_value"]
    with pytest.raises(ValueError, match="Choose Welch"):
        calculate("anova")


def test_without_a_test_the_result_says_so():
    [comparison] = calculate("descriptive")["statistics"]["comparisons"]
    assert comparison["status"] == "not_tested" and "No significance test was chosen" in comparison["reason"]


SPLIT = {"run_id": "R", "sample": "p21", "cultures": 3, "wells_per_culture": 4, "confirmed": False}


def test_p_values_wait_for_the_split_and_for_the_answer():
    result, confirmed = {**calculate("welch"), "run_id": "R"}, {"design_type": "independent", "confirmed": True}
    assert waiting_reason(result, Reading(confirmed, [], {})) is None
    assert waiting_reason(result, Reading(confirmed, [{**SPLIT, "confirmed": True}], {})) is None and waiting_reason(result, Reading(confirmed, [{**SPLIT, "run_id": "other"}], {})) is None
    assert "3 cultures × 4 qPCR wells" in waiting_reason(result, Reading(confirmed, [SPLIT], {}))
    assert "separate cultures" in waiting_reason(result, Reading({}, [], {}))
    assert "Calculate again" in waiting_reason(result, Reading({"design_type": "paired", "confirmed": True}, [], {}))


def test_a_result_without_a_test_asks_the_same_question_unless_that_was_the_choice():
    result = {**calculate("descriptive"), "run_id": "R"}
    assert waiting_reason(result, Reading({"design_type": "none", "confirmed": True}, [], {})) is None
    assert "separate cultures" in waiting_reason(result, Reading({}, [], {}))
    # Saved before the app had this question: confirming it is not enough, there is no p-value to show yet.
    shown = with_open_questions(result, Reading({"design_type": "independent", "confirmed": True}, [], {}))["statistics"]
    assert "Calculate again" in shown["comparisons"][0]["reason"] and shown["comparisons"][0]["status"] == "waiting"
    assert "Calculate again" in waiting_reason(calculate("welch"), Reading({"design_type": "none", "confirmed": True}, [], {}))
    assert waiting_reason({"samples": []}, Reading({}, [], {})) is None


def test_a_waiting_result_shows_no_number_that_depends_on_the_test():
    result = calculate("paired")
    shown = with_open_questions(result, Reading({}, [], {}))["statistics"]
    [comparison] = shown["comparisons"]
    assert comparison["status"] == "waiting" and comparison["p_value"] is None and comparison["adjusted_p_value"] is None
    assert not {"delta_ct_ci", "statistic", "df"} & set(comparison) and comparison["reason"] == shown["waiting"]
    assert comparison["pairs"], "the pairs are what the scientist has to check"
    assert result["statistics"]["comparisons"][0]["p_value"] is not None, "the saved result is not changed"
    assert with_open_questions({}, Reading({}, [], {})) == {}


@pytest.fixture()
def experiment(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "DB_PATH", tmp_path / "qpcr.db")
    monkeypatch.setattr(api, "UPLOAD_DIR", tmp_path)
    api.init_db()
    client = TestClient(api.app)
    project = client.post("/api/projects", json={"name": "P"}).json()["id"]
    # One name on the 12 wells of a condition: three cultures in blocks of 2 x 2 wells.
    lines = ["Well,Sample Name,Target Name,CT"]
    for g, gene in enumerate(("T", "GAPDH")):
        for i, name in enumerate(("p21", "scrmbl")):
            for well in range(12):
                culture = well % 6 // 2
                ct = 18 + (0 if gene == "GAPDH" else (5 if name == "p21" else 8) + culture * .4 + (culture == 1) * i * .3)
                lines.append(f"{chr(65 + g * 2 + well // 6)}{i * 6 + well % 6 + 1},{name},{gene},{ct}")
    created = client.post(f"/api/projects/{project}/upload", files={"files": ("x.csv", "\n".join(lines).encode(), "text/csv")}).json()
    return client, f"/api/projects/{project}/experiments/{created['id']}"


def analyse(client, path, method="welch"):
    detail = client.get(path).json()
    groups = {r["sample"]: r["sample"].rpartition(".")[0] for r in detail["raw_records"]}
    scr = sorted(name for name, group in groups.items() if group == "scrmbl")
    body = {"target_assays": ["T"], "reference_assays": ["GAPDH"], "run_id": detail["parsed_summary"]["runs"][0]["id"], "sample_groups": groups,
            "comparison_controls": {"p21": scr, "scrmbl": scr}, "statistics_method": method}
    saved = client.post(path + "/analyze-batch", json=body)
    assert saved.status_code == 200, saved.text
    return saved.json()["results"][0]


def library(client):
    return client.get("/api/projects").json()[0]["experiments"][0]["library_summary"]


def comparison(client, path):
    result = client.get(path).json()["analysis_result"]
    [version] = [v for v in client.get(path + "/analyses").json() if v["id"] == result["analysis_id"]]
    assert version["result"]["statistics"] == result["statistics"]
    return result["statistics"]["comparisons"][0]


def test_confirming_shows_the_p_value_without_a_new_calculation_and_another_split_withdraws_it(experiment):
    client, path = experiment
    assert analyse(client, path)["statistics"]["comparisons"][0]["status"] == "waiting"
    run = client.get(path).json()["parsed_summary"]["runs"][0]["id"]
    assert "3 cultures × 4 qPCR wells" in comparison(client, path)["reason"] and library(client)["p_values_wait"]
    assert client.post(path + "/replicate-splits/confirm", json={"run_id": run}).status_code == 200
    assert "separate cultures" in comparison(client, path)["reason"]
    revision = client.get(path).json()["context_revision"]
    answered = client.patch(path + "/design", json={"design_type": "independent", "confirmed": True})
    assert answered.status_code == 200 and answered.json()["context_revision"] == revision, "a confirmation changes no number"
    assert comparison(client, path)["status"] == "tested" and comparison(client, path)["p_value"] < .05
    assert not library(client)["p_values_wait"]
    # The other answer needs the other test.
    other = client.patch(path + "/design", json={"design_type": "paired", "confirmed": True}).json()
    assert other["context_revision"] == revision + 1 and comparison(client, path)["status"] == "waiting"
    [rebuilt] = client.post(path + "/rebuild").json()["results"]
    assert rebuilt["statistics"]["method"] == "paired" and rebuilt["statistics"]["comparisons"][0]["status"] == "tested"
    assert rebuilt["statistics"]["comparisons"][0]["pairs"][0] == ["p21.1", "scrmbl.1"]
    split = client.get(path).json()["replicate_splits"][0]
    changed = client.post(path + "/replicate-splits", json={"run_id": run, "plate": split["plate"], "samples": ["p21", "scrmbl"], "wells_per_culture": 2})
    assert changed.status_code == 200, changed.text
    assert comparison(client, path)["status"] == "waiting" and comparison(client, path)["p_value"] is None


def served_p_values(client, path):
    """The p-values of every route that returns a result."""
    project = path.split("/experiments")[0]
    versions = client.get(path + "/analyses").json()
    results = [client.get(path).json()["analysis_result"], client.get("/api/projects").json()[0]["experiments"][0]["analysis_result"],
               client.get(project + "/experiments").json()[0]["analysis_result"], *(v["result"] for v in versions),
               *(client.get(f"{path}/analyses/{v['id']}/export.json").json()["result"] for v in versions)]
    found = [c[key] for r in results for c in r["statistics"]["comparisons"] for key in ("p_value", "adjusted_p_value")]
    sheet = load_workbook(io.BytesIO(client.get(path + "/export.xlsx").content), data_only=True)["Summary"]
    header, *rows = [row for row in sheet.iter_rows(values_only=True) if any(row)]
    return [p for p in [*found, *(row[i] for row in rows for i, name in enumerate(header) if name and "p-value" in str(name).lower())] if isinstance(p, float)]


def confirm(client, path, answer="independent"):
    run = client.get(path).json()["parsed_summary"]["runs"][0]["id"]
    client.post(path + "/replicate-splits/confirm", json={"run_id": run})
    assert client.patch(path + "/design", json={"design_type": answer, "confirmed": True}).status_code == 200


def split_again(client, path, wells):
    run, plate = client.get(path).json()["parsed_summary"]["runs"][0]["id"], client.get(path).json()["replicate_splits"][0]["plate"]
    assert client.post(path + "/replicate-splits", json={"run_id": run, "plate": plate, "samples": ["p21", "scrmbl"], "wells_per_culture": wells}).status_code == 200


def undo_split(client, path):
    detail = client.get(path).json()
    undone = client.delete(path + "/replicate-splits", params={"run_id": detail["parsed_summary"]["runs"][0]["id"]})
    assert undone.status_code == 200, undone.text


def test_no_route_gives_a_p_value_before_the_replicates_are_confirmed(experiment):
    client, path = experiment
    analyse(client, path)
    assert served_p_values(client, path) == []
    confirm(client, path)
    assert len(served_p_values(client, path)) >= 10


@pytest.mark.parametrize("answered_first", [False, True])
def test_undoing_the_split_takes_the_p_values_of_the_old_cultures_away(experiment, answered_first):
    client, path = experiment
    analyse(client, path)
    if answered_first:
        confirm(client, path)
    undo_split(client, path)
    confirm(client, path)
    assert served_p_values(client, path) == [] and "Calculate again" in comparison(client, path)["reason"]


def test_confirming_another_split_does_not_confirm_the_one_that_was_calculated(experiment):
    client, path = experiment
    analyse(client, path)
    split_again(client, path, 2)
    confirm(client, path)
    assert served_p_values(client, path) == [] and "wells of the cultures" in comparison(client, path)["reason"]


def test_added_plates_ask_the_question_again(experiment):
    client, path = experiment
    analyse(client, path)
    confirm(client, path, "paired")
    lines = ["Well,Sample Name,Target Name,CT", *(f"{row}{n},{name}_{n},{gene},{20 + n / 7}" for row, name, gene in (("A", "a", "T"), ("B", "b", "T"), ("C", "a", "GAPDH"), ("D", "b", "GAPDH")) for n in (1, 2, 3))]
    added = client.post(path + "/plates", files={"files": ("second.csv", "\n".join(lines).encode(), "text/csv")})
    assert added.status_code == 200, added.text
    design = client.get(path).json()["experiment_design"]
    assert design["design_type"] == "paired" and not design["confirmed"]


def test_an_answer_alone_keeps_the_notes_and_a_changed_answer_is_not_confirmed_by_itself(experiment):
    client, path = experiment
    client.patch(path + "/design", json={"time_origin": "Transfection", "efficiency_note": "98%"})
    revision = client.get(path).json()["context_revision"]
    answered = client.patch(path + "/design", json={"design_type": "independent", "confirmed": True}).json()
    assert answered["experiment_design"]["time_origin"] == "Transfection" and answered["experiment_design"]["efficiency_note"] == "98%"
    assert answered["context_revision"] == revision
    assert not client.patch(path + "/design", json={"design_type": "paired"}).json()["experiment_design"]["confirmed"]


def test_only_an_answer_can_be_confirmed(experiment):
    client, path = experiment
    refused = client.patch(path + "/design", json={"confirmed": True})
    assert refused.status_code == 422 and "replicate 1" in refused.json()["detail"]
