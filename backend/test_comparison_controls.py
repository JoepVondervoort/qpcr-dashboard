"""Each condition compared with its own control, chosen by the scientist."""
import pytest
from fastapi.testclient import TestClient

import backend.app as api
from backend.qpcr_engine.calculations import summarize_results

DELTA = {"25 nm p21": 4, "25nm scrmbl": 8, "75 nM p21": 5, "75 nM scrmbl": 7, "CMV + DOX": 2, "CMV - DOX": 6}
OWN = {"25 nm p21": "25nm scrmbl", "25nm scrmbl": "25nm scrmbl", "75 nM p21": "75 nM scrmbl", "75 nM scrmbl": "75 nM scrmbl",
       "CMV + DOX": "CMV - DOX", "CMV - DOX": "CMV - DOX"}


def rows(delta=DELTA, missing=()):
    return [{"run_id": "R", "sample": f"{condition}.{n}", "assay": assay, "well": f"{condition}{n}{assay}", "row_number": 0, "sheet": "S",
             "ct": None if (condition, assay) in missing else 18 + (value + (n - 2) * .2 if assay == "T" else 0),
             "status": "undetermined" if (condition, assay) in missing else "detected"}
            for condition, value in delta.items() for n in (1, 2, 3) for assay in ("T", "REF")]


def members(condition):
    return [f"{condition}.{n}" for n in (1, 2, 3)]


def calculate(records=None, controls=None, **changes):
    controls = controls or {condition: members(control) for condition, control in OWN.items()}
    records = records or rows()
    groups = {r["sample"]: r["sample"][:-2] for r in records}
    return summarize_results(records, "T", ["REF"], **{**dict(run_id="R", comparison_controls=controls, sample_groups=groups), **changes})


def fold(result, condition):
    return [round(s["fold_change"], 3) if s["fold_change"] is not None else None for s in result["samples"] if s["sample"][:-2] == condition]


def test_every_condition_uses_its_own_control_without_entering_a_dose():
    result = calculate()
    assert fold(result, "25 nm p21")[1] == 16
    assert fold(result, "75 nM p21")[1] == 4
    assert fold(result, "CMV + DOX")[1] == 16
    assert fold(result, "CMV - DOX")[1] == 1
    assert result["baseline_matching"] == "condition"
    assert not result["comparison_warnings"]
    comparisons = {c["condition"]: c["baseline_samples"] for c in result["statistics"]["comparisons"]}
    assert comparisons == {c: members(OWN[c]) for c in ("25 nm p21", "75 nM p21", "CMV + DOX")}


def test_welch_tests_compare_each_condition_with_its_own_control():
    result = calculate(statistics_method="welch", assumptions_confirmed=True)
    assert all(c["status"] == "tested" and c["control_n"] == 3 for c in result["statistics"]["comparisons"])
    assert "own control" in result["statistics"]["family"]


def test_a_control_at_another_dose_is_allowed_with_a_warning():
    controls = {condition: members(control) for condition, control in OWN.items()} | {"25 nm p21": members("75 nM scrmbl")}
    result = calculate(controls=controls)
    assert fold(result, "25 nm p21")[1] == 8
    assert result["comparison_warnings"] == ["25 nm p21 (25 nM) is compared with 75 nM scrmbl (75 nM), a different concentration."]
    assert "different concentration" in result["baseline_note"]


def test_several_control_conditions_can_be_pooled_on_purpose():
    pooled = [*members("25nm scrmbl"), *members("75 nM scrmbl")]
    result = calculate(controls={**{c: members(o) for c, o in OWN.items()}, "25 nm p21": pooled, "25nm scrmbl": pooled,
                                 "75 nM p21": pooled, "75 nM scrmbl": pooled})
    assert fold(result, "25 nm p21")[1] == round(2 ** (7.5 - 4), 3)


@pytest.mark.parametrize("change,message", [
    ({"CMV + DOX": []}, "Choose what CMV \\+ DOX is compared with"),
    ({"CMV + DOX": ["nope"]}, "nope"),
    ({"25nm scrmbl": members("75 nM scrmbl")}, "is itself a control"),
])
def test_unclear_comparisons_are_refused_with_the_reason(change, message):
    with pytest.raises(ValueError, match=message):
        calculate(controls={**{c: members(o) for c, o in OWN.items()}, **change})


def test_a_target_missing_in_one_control_leaves_the_other_comparisons():
    result = calculate(rows(missing=[("CMV - DOX", "T")]))
    assert fold(result, "25 nm p21")[1] == 16
    assert fold(result, "CMV + DOX") == [None] * 3
    assert {s["result_status"] for s in result["samples"] if s["sample"].startswith("CMV + DOX")} == {"control_unavailable"}
    assert "CMV - DOX" in result["baseline_note"]
    # It stays in the declared family, untested, with the reason.
    untested = next(c for c in result["statistics"]["comparisons"] if c["condition"] == "CMV + DOX")
    assert untested["status"] == "not_tested" and "not detected" in untested["reason"]


def test_no_usable_control_at_all_is_an_error():
    with pytest.raises(ValueError, match="T was not detected"):
        calculate(rows(missing=[(c, "T") for c in ("CMV - DOX", "25nm scrmbl", "75 nM scrmbl")]))


def test_a_failed_control_is_never_counted_as_a_treatment():
    """The tests planned stay the treatments, whether or not a control worked."""
    welch = dict(statistics_method="welch", assumptions_confirmed=True)
    result = calculate(rows(missing=[("CMV - DOX", "T")]), **welch)
    assert {c["condition"] for c in result["statistics"]["comparisons"]} == {"25 nm p21", "75 nM p21", "CMV + DOX"}
    assert next(g for g in result["statistics"]["groups"] if g["condition"] == "CMV - DOX")["is_baseline"] is True


def without(records, sample, assay):
    return [{**r, "ct": None, "status": "undetermined"} if (r["sample"], r["assay"]) == (sample, assay) else r for r in records]


def test_one_failed_control_replicate_can_be_left_out_for_a_condition():
    controls = {c: members(o) for c, o in OWN.items()} | {"25 nm p21": ["25nm scrmbl.1", "25nm scrmbl.2"]}
    result = calculate(without(rows(), "25nm scrmbl.3", "T"), controls)
    assert all(value is not None for value in fold(result, "25 nm p21"))
    # The same replicate left out of the control's own average: that condition is still a control.
    result = calculate(controls=controls | {"25nm scrmbl": ["25nm scrmbl.1", "25nm scrmbl.2"]})
    assert "25nm scrmbl" not in {c["condition"] for c in result["statistics"]["comparisons"]}


def test_a_control_used_in_part_is_said():
    controls = {c: members(o) for c, o in OWN.items()} | {"25 nm p21": ["25nm scrmbl.1", "25nm scrmbl.2"]}
    assert calculate(controls=controls)["comparison_warnings"] == ["25 nm p21 is compared with 2 of the 3 cultures of 25nm scrmbl."]
    result = calculate(controls=controls | {"25nm scrmbl": ["25nm scrmbl.1", "25nm scrmbl.2"]})
    assert sorted(result["comparison_warnings"]) == ["25 nm p21 is compared with 2 of the 3 cultures of 25nm scrmbl.", "Control 25nm scrmbl uses 2 of its 3 cultures."]
    # Each group says what its 1× is, also a control that uses only some of its cultures.
    assert {g["condition"]: g["baseline_samples"] for g in result["statistics"]["groups"]}["25nm scrmbl"] == ["25nm scrmbl.1", "25nm scrmbl.2"]


def test_a_dose_at_the_end_of_a_label_is_not_repeated_and_the_choice_is_kept():
    records = [{**r, "sample": r["sample"].replace("25 nm p21", "p21 25 nM + DOX 1 uM")} for r in rows()]
    groups = {r["sample"]: r["sample"][:-2] for r in records}
    groups = {s: f"{g} · 25 nM" if g.startswith("p21") else g for s, g in groups.items()}
    controls = {{"25 nm p21": "p21 25 nM + DOX 1 uM · 25 nM"}.get(c, c): members(o) for c, o in OWN.items()}
    metadata = {s: {"concentration_nm": 25} for s in groups if s.startswith("p21")}
    result = calculate(records, controls, sample_groups=groups, sample_metadata=metadata)
    assert set(result["sample_groups"].values()) == set(controls) == set(result["comparison_controls"])
    # A label sent without its dose: the saved choice follows the label the result shows.
    plain = {s: g.removesuffix(" · 25 nM") for s, g in groups.items()}
    result = calculate(records, {c.removesuffix(" · 25 nM"): v for c, v in controls.items()}, sample_groups=plain, sample_metadata=metadata)
    assert set(result["sample_groups"].values()) == set(result["comparison_controls"])


# --- through the API: import, split, compare, confirm -------------------------------------------------

def shared_name_csv():
    lines = ["Well,Sample Name,Target Name,CT"]
    for g, (assay, ref) in enumerate([("T", False), ("GAPDH", True)]):
        for i, (condition, delta) in enumerate(DELTA.items()):
            for culture in range(3):
                for r in range(2):
                    for c in range(2):
                        col = (i % 4) * 6 + culture * 2 + c + 1
                        ct = 18 + (0 if ref else delta + (culture - 1) * .4) + r * .02 + c * .03
                        lines.append(f"{chr(65 + g * 4 + (i // 4) * 2 + r)}{col},{condition},{assay},{ct:.3f}")
    return "\n".join(lines).encode()


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "DB_PATH", tmp_path / "qpcr.db")
    monkeypatch.setattr(api, "UPLOAD_DIR", tmp_path)
    api.init_db()
    return TestClient(api.app)


@pytest.fixture()
def imported(client):
    project = client.post("/api/projects", json={"name": "P"}).json()["id"]
    created = client.post(f"/api/projects/{project}/upload", files={"files": ("svh.csv", shared_name_csv(), "text/csv")}).json()
    path = f"/api/projects/{project}/experiments/{created['id']}"
    return path, client.get(path).json()


def request(experiment, **changes):
    run = experiment["parsed_summary"]["runs"][0]["id"]
    names = sorted({r["sample"] for r in experiment["raw_records"]})
    groups = {n: n[:-2] for n in names}
    controls = {c: [n for n in names if groups[n] == o] for c, o in OWN.items()}
    return {"target_assay": "T", "target_assays": ["T"], "reference_assays": ["GAPDH"], "run_id": run, "sample_groups": groups,
            "comparison_controls": controls, **changes}


def test_import_splits_shared_names_and_says_so(imported):
    _, experiment = imported
    assert len({r["sample"] for r in experiment["raw_records"]}) == 18
    assert experiment["layout_checks"] == []
    splits = experiment["replicate_splits"]
    assert len(splits) == 6 and all(s["cultures"] == 3 and not s["confirmed"] for s in splits)
    assert {r["instrument_sample"] for r in experiment["raw_records"]} == set(DELTA)


def test_fold_changes_need_no_confirmation_but_p_values_do(client, imported):
    path, experiment = imported
    result = client.post(path + "/analyze-batch", json=request(experiment))
    assert result.status_code == 200, result.text
    assert client.patch(path + "/design", json={"time_origin": "Transfection", "design_type": "independent", "experimental_unit": "culture well",
                                                "confirmed": True}).status_code == 200
    welch = dict(statistics_method="welch", assumptions_confirmed=True)
    refused = client.post(path + "/analyze-batch", json=request(experiment, **welch))
    assert refused.status_code == 422 and "Confirm the replicates" in refused.json()["detail"]
    run = experiment["parsed_summary"]["runs"][0]["id"]
    assert all(s["confirmed"] for s in client.post(path + "/replicate-splits/confirm", json={"run_id": run}).json()["replicate_splits"])
    tested = client.post(path + "/analyze-batch", json=request(experiment, **welch))
    assert tested.status_code == 200, tested.text
    assert {c["n"] for c in tested.json()["results"][0]["statistics"]["comparisons"]} == {3}


def test_changing_and_undoing_the_split(client, imported):
    path, experiment = imported
    run = experiment["parsed_summary"]["runs"][0]["id"]
    change = {"run_id": run, "plate": None, "samples": ["CMV - DOX"], "wells_per_culture": 2}
    changed = client.post(path + "/replicate-splits", json=change).json()
    assert next(s for s in changed["replicate_splits"] if s["sample"] == "CMV - DOX")["cultures"] == 6
    uneven = client.post(path + "/replicate-splits", json={**change, "wells_per_culture": 5})
    assert uneven.status_code == 422 and "CMV - DOX" in uneven.json()["detail"]
    undone = client.delete(path + "/replicate-splits", params={"run_id": run}).json()
    assert undone["replicate_splits"] == [] and {r["sample"] for r in undone["raw_records"]} == set(DELTA)
    assert len(undone["split_suggestions"]) == 6
    assert client.delete(path + "/replicate-splits", params={"run_id": run}).status_code == 409


def test_the_setup_draft_and_recalculation_keep_the_comparisons(client, imported):
    path, experiment = imported
    payload = request(experiment)
    saved = client.put(path + "/analysis-setup", json={**payload, "analyse_all": True})
    assert saved.status_code == 200, saved.text
    assert saved.json()["analysis_setup_drafts"][payload["run_id"]]["comparisonControls"] == payload["comparison_controls"]
    first = client.post(path + "/analyze-batch", json=payload).json()["results"][0]
    # Controls chosen per condition are a deliberate choice, not an old result that pooled doses.
    assert not any(v["result"].get("requires_concentration_review") for v in client.get(path + "/analyses").json())
    assert client.get(path).json()["analysis_result"].get("requires_concentration_review") is None
    rebuilt = client.post(path + "/rebuild").json()
    assert not rebuilt["errors"]
    assert [s["fold_change"] for s in rebuilt["results"][0]["samples"]] == [s["fold_change"] for s in first["samples"]]
    # A condition renamed later keeps its control.
    key = next(k for k in experiment["sample_instances"] if "CMV + DOX.1" in k)
    renamed = {k: {**v, "condition": "Induced", "series": "Induced"} for k, v in experiment["sample_instances"].items() if "CMV + DOX" in k}
    assert key in renamed and client.patch(path + "/sample-instances", json=renamed).status_code == 200
    again = client.post(path + "/rebuild").json()
    assert not again["errors"], again["errors"]
    assert "Induced" in {c["condition"] for c in again["results"][0]["statistics"]["comparisons"]}
