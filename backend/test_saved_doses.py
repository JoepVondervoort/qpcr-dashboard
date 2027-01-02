"""Doses that earlier versions misread because of a comma, and that were saved in step 1 before the update."""
import csv
import io
import json

import pytest

from backend.qpcr_engine.outdated import mark_for_review
from backend.qpcr_engine.review import name_checks, sample_instance_id, unchecked_numbers
from backend.qpcr_engine.sample_metadata import infer_sample_metadata

NAMES = ("drug 0,5 nM", "drug 2,50 nM", "ctrl 50 nM")


def saved(name, dose):
    return {**infer_sample_metadata(name), "concentration_nm": dose}


@pytest.mark.parametrize("name,dose,other", [
    ("drug 0,5 nM.1", 5, "0.5 nM"), ("drug 2,5 nM.1", 5, "2.5 nM"), ("drug 2,50 nM.1", 50, "2.5 nM"), ("day 0,50 nM.1", 50, "0.5 nM")])
def test_a_saved_dose_that_was_misread_is_asked_about_once(name, dose, other):
    record, key = {"run_id": "r", "sample": name}, sample_instance_id("r", name)
    question = name_checks([record], overrides={key: saved(name, dose)})[key]
    assert f"is saved as {dose} nM" in question and other in question
    # Annotations of the first versions were saved by name only.
    assert name_checks([record], legacy={name: saved(name, dose)}) == {key: question}
    assert name_checks([record], overrides={key: saved(name, dose)}, checked=[name.partition(" ")[2][:-2]]) == {}
    assert name_checks([record], overrides={key: saved(name, dose)}, checked=["9,5 nM"]) == {key: question}


@pytest.mark.parametrize("name,dose", [("drug 0,5 nM.1", .5), ("drug 2,50 nM.1", 2.5), ("drug 2,50 nM.1", None), ("drug 50 nM.1", 50), ("drug 2, 50 nM.1", 50), ("drug.1", 5)])
def test_a_saved_dose_that_no_version_misread_is_not_asked_about(name, dose):
    key = sample_instance_id("r", name)
    assert unchecked_numbers([{"run_id": "r", "sample": name}], overrides={key: saved(name, dose)}) == {}


def test_a_technical_control_has_no_dose_to_check():
    key = sample_instance_id("r", "x 0,5 nM")
    assert unchecked_numbers([{"run_id": "r", "sample": "x 0,5 nM"}], overrides={key: {**saved("x 0,5 nM", 5), "role": "technical_control"}}) == {}


@pytest.fixture
def experiment(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    import backend.app as api
    monkeypatch.setattr(api, "DB_PATH", tmp_path / "test.db")
    monkeypatch.setattr(api, "UPLOAD_DIR", tmp_path)
    api.init_db()
    client = TestClient(api.app)
    project = client.post("/api/projects", json={"name": "Commas"}).json()["id"]
    content = io.StringIO()
    writer = csv.writer(content)
    writer.writerow(["Well Position", "Sample Name", "Target Name", "CT"])
    rows = [(f"{name}.{culture}", gene, ct + index + culture / 10) for gene, ct in (("T", 26), ("GAPDH", 18)) for index, name in enumerate(NAMES) for culture in (1, 2)]
    for index, row in enumerate(rows):
        writer.writerow([f"A{index + 1}", *row])
    upload = client.post(f"/api/projects/{project}/upload", files={"file": ("commas.csv", content.getvalue().encode())}).json()["id"]
    path = f"/api/projects/{project}/experiments/{upload}"

    def as_before_the_update():
        """What 0.2.3 left behind once step 1 was saved: the misread doses, a result made with them, and no check."""
        with api.get_db() as conn:
            metadata = json.loads(conn.execute("SELECT metadata FROM experiments WHERE id=?", (upload,)).fetchone()["metadata"])
            metadata.pop("numbers_checked", None)
            conn.execute("UPDATE experiments SET metadata=? WHERE id=?", (json.dumps(metadata), upload))
            for row in conn.execute("SELECT id, result_json FROM analysis_versions").fetchall():
                conn.execute("UPDATE analysis_versions SET result_json=? WHERE id=?", (json.dumps({**json.loads(row["result_json"]), "method_version": "3.6"}), row["id"]))
    return client, path, as_before_the_update


def test_a_misread_dose_cannot_be_calculated_with_again_before_it_is_checked(experiment):
    client, path, as_before_the_update = experiment
    opened = client.get(path).json()
    misread = {"drug 0,5 nM": 5, "drug 2,50 nM": 50, "ctrl 50 nM": 50}
    annotations = {key: {**value, "concentration_nm": misread[value["condition"]]} for key, value in opened["sample_instances"].items()}
    answered = client.patch(path + "/sample-instances", json=annotations).json()
    assert answered["name_checks"] == {}
    request = {"target_assay": "T", "reference_assays": ["GAPDH"], "run_id": opened["parsed_summary"]["runs"][0]["id"],
               "baseline_samples": ["ctrl 50 nM.1", "ctrl 50 nM.2"], "sample_groups": {f"{name}.{culture}": name for name in NAMES for culture in (1, 2)},
               "comparison_controls": {name: ["ctrl 50 nM.1", "ctrl 50 nM.2"] for name in NAMES}}
    first = client.post(path + "/analyze", json=request)
    assert first.status_code == 200, first.text

    as_before_the_update()
    after = client.get(path).json()
    assert {json.loads(key)[1] for key in after["name_checks"]} == {"drug 0,5 nM.1", "drug 0,5 nM.2", "drug 2,50 nM.1", "drug 2,50 nM.2"}
    assert client.get(path + "/analyses").json()[0]["result"]["requires_dose_review"] is True
    refused = client.post(path + "/analyze", json=request)
    assert refused.status_code == 409 and "0.5 nM" in refused.json()["detail"] and "step 1" in refused.json()["detail"]
    rebuilt = client.post(path + "/rebuild").json()
    assert not rebuilt["results"] and "step 1" in rebuilt["errors"][0]["reason"]

    doses = {"drug 0,5 nM": .5, "drug 2,50 nM": 50}
    checked = client.patch(path + "/sample-instances", json={key: {**after["sample_instances"][key], "concentration_nm": doses[after["sample_instances"][key]["condition"]]}
                                                             for key in after["name_checks"]}).json()
    assert checked["name_checks"] == {}
    rebuilt = client.post(path + "/rebuild").json()
    assert not rebuilt["errors"]
    assert {row["sample"]: row["concentration_nm"] for row in rebuilt["results"][0]["samples"]}["drug 0,5 nM.1"] == .5
    newest = client.get(path + "/analyses").json()[0]["result"]
    assert newest["method_version"] == "3.8" and "requires_dose_review" not in newest


def test_the_export_says_that_the_dose_may_be_wrong():
    from backend.qpcr_engine.export_rows import DOSES_MISREAD, reasons_to_check
    result = mark_for_review({"method_version": "3.6", "target_assay": "T", "context_revision": 1, "baseline_matching": "condition", "samples": [{"sample": "drug 0,5 nM.1", "concentration_nm": 5}]})
    assert reasons_to_check(result, 1, frozenset()) == [DOSES_MISREAD] and "may have misread" in DOSES_MISREAD
