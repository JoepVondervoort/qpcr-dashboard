"""Time points with a comma: "0,5 h" is read, "1,5 h" and "day 1,5" are asked about."""
import csv
import io
import json
from pathlib import Path

import pytest

from backend.qpcr_engine.baseline import course_of
from backend.qpcr_engine.outdated import mark_for_review, requires_review
from backend.qpcr_engine.review import checked_numbers, instances, name_checks, sample_instance_id, unchecked_numbers
from backend.qpcr_engine.sample_metadata import analysis_group, infer_sample_metadata, series_at

# The frontend reads the same list (tests/timeCommas.test.mjs), so that both give every name the same time.
TIMES = json.loads((Path(__file__).parents[1] / "frontend" / "tests" / "timeNames.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("name,timepoint,unit,series", TIMES["read"])
def test_a_time_point_with_a_comma_is_read_only_when_it_is_clear(name, timepoint, unit, series):
    found = infer_sample_metadata(name)
    assert (found["timepoint"], found["time_unit"], found["series"]) == (timepoint, unit, series)
    assert "enter the time point" not in found.get("name_check", "")


@pytest.mark.parametrize("name,unit,question", TIMES["unclear"])
def test_an_unclear_time_point_stays_empty_and_is_asked_about(name, unit, question):
    found = infer_sample_metadata(name)
    assert found["timepoint"] is None and found["time_unit"] == unit
    assert found["series"] == found["condition"], "the name stays as typed until the scientist answers"
    assert f"{question}; enter the time point" in found["name_check"]


def test_a_time_right_before_a_dose_is_a_guess_that_is_shown():
    assert "The time point was read from “day 0”" in infer_sample_metadata("drug day 0,5 nM")["name_check"]
    assert "The time point was read from “day 3”" in infer_sample_metadata("drug day 3,24h")["name_check"]


@pytest.mark.parametrize("condition,timepoint,series,group", TIMES["group"])
def test_the_condition_keeps_what_does_not_belong_to_the_time(condition, timepoint, series, group):
    metadata = {**infer_sample_metadata(condition), "timepoint": timepoint, "series": series}
    assert analysis_group(metadata) == group


def test_names_with_a_comma_never_share_a_condition():
    names = ["drug 0,5 h", "drug 1,5 h", "drug 2,5 h", "drug 5 h", "drug 1,24 h", "drug 2,24 h"]
    groups = {analysis_group({**infer_sample_metadata(name), "timepoint": time}) for name in names for time in (5, 24)}
    assert len(groups) == 2 * len(names)


def test_names_that_are_only_a_time_point_share_one_course():
    assert course_of({"series": "1,5 h", "timepoint": 1.5, "time_unit": "hour"}) == course_of({"series": "24 h", "timepoint": 24, "time_unit": "hour"}) == ""
    assert course_of({"series": "drug 1,5 h", "timepoint": None}) == "drug 1,5 h"


def saved(name, timepoint):
    return {**infer_sample_metadata(name), "timepoint": timepoint}


@pytest.mark.parametrize("name,timepoint,text,question", [
    ("drug 0,5 h.1", 5, "0,5 h", "“0,5 h” is saved as Hour 5, but can mean Hour 0.5. Check the time point."),
    ("drug 1,5 h.1", 5, "1,5 h", "“1,5 h” is saved as Hour 5, but can mean Hour 1.5. Check the time point."),
    ("drug day 1,5.1", 1, "day 1,5", "“day 1,5” is saved as Day 1, but can mean Day 1.5. Check the time point.")])
def test_a_saved_time_point_that_was_misread_is_asked_about_once(name, timepoint, text, question):
    records, key = [{"run_id": "r", "sample": name}], sample_instance_id("r", name)
    assert name_checks(records, overrides={key: saved(name, timepoint)}) == {key: question}
    checked = checked_numbers([], {key: saved(name, timepoint)})
    assert checked == [text] and name_checks(records, overrides={key: saved(name, timepoint)}, checked=checked) == {}


@pytest.mark.parametrize("name,timepoint", [("drug 0,5 h.1", .5), ("drug 1,5 h.1", 1.5), ("drug 1,5 h.1", None), ("drug 24 h.1", 24), ("drug 2, 24 h.1", 24), ("drug day 1.5", 1), ("drug day 0,5 nM", 0)])
def test_a_saved_time_point_that_no_version_misread_is_not_asked_about(name, timepoint):
    assert unchecked_numbers([{"run_id": "r", "sample": name}], overrides={sample_instance_id("r", name): saved(name, timepoint)}) == {}


def test_a_dose_and_a_time_are_asked_about_together():
    name, key = "drug 0,5 nM 0,5 h", sample_instance_id("r", "drug 0,5 nM 0,5 h")
    question = unchecked_numbers([{"run_id": "r", "sample": name}], overrides={key: {**saved(name, 5), "concentration_nm": 5}})[key]
    assert "Check the concentration." in question and "Check the time point." in question


def test_an_old_result_with_such_a_time_point_is_out_of_date():
    def result(name, timepoint, version="3.7", unit="hour"):
        return {"method_version": version, "run_id": "r", "target_assay": "T", "context_revision": 1, "baseline_matching": "condition", "samples": [{"sample": name, "concentration_nm": None}],
                "sample_instances": {sample_instance_id("r", name): {"condition": name, "timepoint": timepoint, "time_unit": unit}}}
    from backend.qpcr_engine.export_rows import TIMES_MISREAD, reasons_to_check
    for name, timepoint, unit in (("drug 0,5 h.1", 5, "hour"), ("drug 1,5 h.1", 5, "hour"), ("drug day 1,5.1", 1, "day")):
        old = mark_for_review(result(name, timepoint, unit=unit))
        assert old["requires_time_review"] is True and requires_review(old)
        assert reasons_to_check(old, 1, frozenset()) == [TIMES_MISREAD]
        assert "requires_time_review" not in mark_for_review(result(name, timepoint, "3.8", unit))
    for name, timepoint in (("drug 0.5 h.1", .5), ("drug 1,5 h.1", 1.5), ("drug 2, 24 h", 24), ("drug 1,5", None)):
        assert "requires_time_review" not in mark_for_review(result(name, timepoint))


@pytest.mark.parametrize("condition,series,timepoint,unit,expected", TIMES["series"])
def test_the_series_leaves_out_the_time_also_when_an_earlier_version_saved_it(condition, series, timepoint, unit, expected):
    metadata = {"condition": condition, "series": series, "timepoint": timepoint, "time_unit": unit}
    assert series_at(metadata) == expected
    assert series_at({**metadata, "series": expected}) == expected
    record, key = {"run_id": "r", "sample": "a.1"}, sample_instance_id("r", "a.1")
    assert instances([record], overrides={key: metadata})[key]["series"] == expected


def test_a_renamed_sample_keeps_the_question_and_its_result_is_marked():
    key, condition = sample_instance_id("r", "treated.1"), {"condition": "drug 0,5 h", "series": "drug 0,", "timepoint": 5, "time_unit": "hour"}
    result = {"method_version": "3.7", "run_id": "r", "samples": [{"sample": "treated.1"}], "sample_instances": {key: condition}}
    assert mark_for_review(result)["requires_time_review"] is True
    dose = {"method_version": "3.6", "run_id": "r", "baseline_matching": "condition", "samples": [{"sample": "treated.1", "concentration_nm": 5}], "sample_instances": {key: {"condition": "drug 0,5 nM"}}}
    assert mark_for_review(dose)["requires_dose_review"] is True
    corrected = {**dose, "samples": [{"sample": "drug 0,5 nM.1", "concentration_nm": .5}], "sample_instances": {sample_instance_id("r", "drug 0,5 nM.1"): {"condition": "drug 0,0.5 nM"}}}
    assert "requires_dose_review" not in mark_for_review(corrected)


NAMES = ("Scr 0,5 h", "drug 0,5 h", "Scr 24 h", "drug 24 h")


@pytest.fixture
def analysed(tmp_path, monkeypatch):
    """What 0.2.4 left behind after the time was corrected to 0.5: the series "drug 0," and the label "drug 0, · Hour 0.5"."""
    from fastapi.testclient import TestClient
    import backend.app as api
    monkeypatch.setattr(api, "DB_PATH", tmp_path / "test.db")
    monkeypatch.setattr(api, "UPLOAD_DIR", tmp_path)
    api.init_db()
    client, content = TestClient(api.app), io.StringIO()
    project = client.post("/api/projects", json={"name": "Times"}).json()["id"]
    writer = csv.writer(content)
    writer.writerow(["Well Position", "Sample Name", "Target Name", "CT"])
    rows = [(f"{name}.{culture}", gene, ct + index / 2 + culture / 7) for gene, ct in (("T", 26), ("GAPDH", 18)) for index, name in enumerate(NAMES) for culture in (1, 2, 3)]
    for index, row in enumerate(rows):
        writer.writerow([f"{'AB'[index // 12]}{index % 12 + 1}", *row])
    path = f"/api/projects/{project}/experiments/{client.post(f'/api/projects/{project}/upload', files={'file': ('times.csv', content.getvalue().encode())}).json()['id']}"
    opened = client.get(path).json()
    client.patch(path + "/sample-instances", json=opened["sample_instances"])
    groups = {json.loads(key)[1]: analysis_group(value) for key, value in opened["sample_instances"].items()}
    controls = {group: sorted(name for name, other in groups.items() if other == group.replace("drug", "Scr")) for group in groups.values()}
    first = client.post(path + "/analyze", json={"target_assay": "T", "reference_assays": ["GAPDH"], "run_id": opened["parsed_summary"]["runs"][0]["id"], "sample_groups": groups,
                                                 "baseline_samples": sorted({s for chosen in controls.values() for s in chosen}), "comparison_controls": controls, "instance_metadata": opened["sample_instances"]})
    assert first.status_code == 200, first.text

    with api.get_db() as conn:
        for table, column in (("experiments", "metadata"), ("analysis_versions", "result_json"), ("analysis_versions", "request_json")):
            for row in conn.execute(f"SELECT id, {column} AS value FROM {table}").fetchall():
                value = json.loads(row["value"])
                for annotations in (value.get("sample_instances"), value.get("instance_metadata")):
                    for annotation in (annotations or {}).values():
                        annotation["series"] = annotation["series"] + " 0," if "0,5 h" in annotation["condition"] else annotation["series"]
                text = json.dumps({**value, **({"method_version": "3.7"} if column == "result_json" else {})}, ensure_ascii=False).replace("· Hour 0.5", "0, · Hour 0.5")
                conn.execute(f"UPDATE {table} SET {column}=? WHERE id=?", (text, row["id"]))
    return client, path


@pytest.mark.parametrize("change", [{}, {"replicate": "A"}, {"biological_unit_id": "donor 1"}])
def test_after_an_update_a_small_edit_keeps_conditions_and_controls_whole(analysed, change):
    client, path = analysed
    before = client.get(path).json()
    assert before["name_checks"] == {} and {v["series"] for v in before["sample_instances"].values()} == {"Scr", "drug"}
    assert "Scr 0, · Hour 0.5" in client.get(path + "/analyses").json()[0]["result"]["sample_groups"].values()
    key = next(key for key in before["sample_instances"] if json.loads(key)[1] == "Scr 0,5 h.1")
    if change:
        client.patch(path + "/sample-instances", json={key: {**before["sample_instances"][key], **change}})
    rebuilt = client.post(path + "/rebuild").json()
    assert not rebuilt["errors"]
    result = rebuilt["results"][0]
    assert set(result["sample_groups"].values()) == {"Scr · Hour 0.5", "drug · Hour 0.5", "Scr · Hour 24", "drug · Hour 24"}
    drug = next(row for row in result["samples"] if row["sample"] == "drug 0,5 h.1")
    assert drug["baseline_samples"] == ["Scr 0,5 h.1", "Scr 0,5 h.2", "Scr 0,5 h.3"]
