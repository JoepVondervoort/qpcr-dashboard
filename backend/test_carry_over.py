"""Saved controls, exclusions and conditions after samples were moved, renamed or split again."""
import json

import pytest
from fastapi.testclient import TestClient

import backend.app as api
from backend.qpcr_engine.carry_over import Before, carried_controls, carried_annotations, follow_wells
from backend.qpcr_engine.sample_metadata import analysis_group

SAVED = {"siA": "ScrA", "siB": "ScrB", "ScrA": "ScrA", "ScrB": "ScrB"}


def reps(condition, count=3):
    return [f"{condition}.{n}" for n in range(1, count + 1)]


GROUPS = {name: condition for condition in SAVED for name in reps(condition)}
CHOSEN = {condition: reps(control) for condition, control in SAVED.items()}


def carried(after, chosen=CHOSEN, groups=GROUPS, **wells):
    return carried_controls(Before(chosen, groups, wells.get("before", {})), after, wells.get("now", {}))


def test_moving_one_sample_leaves_every_control_as_chosen():
    """The reviewer's case: siB.3 turned out to be siA. siA must not be compared with ScrB."""
    found = carried({**GROUPS, "siB.3": "siA"})
    assert found == {condition: sorted(controls) for condition, controls in CHOSEN.items()}


def test_a_renamed_condition_keeps_its_control_and_a_renamed_control_is_followed():
    after = {name: {"siA": "Knockdown", "ScrA": "Scrambled"}.get(group, group) for name, group in GROUPS.items()}
    found = carried(after)
    assert found["Knockdown"] == reps("ScrA") and found["Scrambled"] == reps("ScrA")
    assert found["siB"] == reps("ScrB")


def test_conditions_that_became_one_are_asked_again_when_their_controls_differ():
    merged = {name: "si" if group in ("siA", "siB") else group for name, group in GROUPS.items()}
    assert "si" not in carried(merged)
    same = {**CHOSEN, "siB": reps("ScrA")}
    assert carried(merged, chosen=same)["si"] == reps("ScrA")


def test_a_condition_that_became_two_passes_its_control_to_both():
    after = {**GROUPS, "siA.1": "siA low", "siA.2": "siA low", "siA.3": "siA high"}
    found = carried(after)
    assert found["siA low"] == found["siA high"] == reps("ScrA")


def test_a_sample_moved_to_another_control_joins_that_control():
    found = carried({**GROUPS, "ScrB.3": "ScrA"})
    assert found["siA"] == found["ScrA"] == [*reps("ScrA"), "ScrB.3"]
    assert found["siB"] == found["ScrB"] == reps("ScrB", 2)


def wells(**samples):
    return {name.replace("_", "."): value.split() for name, value in samples.items()}


BEFORE = {"Drug.1": ["A1", "A2"], "Drug.2": ["A3", "A4"], "Scr.1": ["B1", "B2"], "Scr.2": ["B3", "B4"]}


def test_a_whole_control_condition_stays_whole_after_another_split():
    now = {"Drug.1": ["A1", "A2"], "Drug.2": ["A3", "A4"], **{f"Scr.{n}": [f"B{n}"] for n in range(1, 5)}}
    groups = {name: name[:-2] for name in BEFORE}
    chosen = {"Drug": ["Scr.1", "Scr.2"], "Scr": ["Scr.1", "Scr.2"]}
    after = {name: name[:-2] for name in now}
    assert carried(after, chosen, groups, before=BEFORE, now=now) == {"Drug": reps("Scr", 4), "Scr": reps("Scr", 4)}
    # One control culture was chosen on purpose: its wells are followed, not its number.
    single = {"Drug": ["Scr.2"], "Scr": ["Scr.1", "Scr.2"]}
    assert carried(after, single, groups, before=BEFORE, now=now)["Drug"] == ["Scr.3", "Scr.4"]


def test_follow_wells_finds_the_new_names_and_says_when_they_hold_other_wells():
    assert follow_wells("Drug.2", BEFORE, {"Drug.1": ["A1", "A2"], "outlier": ["A3", "A4"]}) == (["outlier"], True)
    assert follow_wells("Drug.2", BEFORE, {"Drug.3": ["A3"], "Drug.4": ["A4"]}) == (["Drug.3", "Drug.4"], True)
    assert follow_wells("Drug.2", BEFORE, {"Drug": ["A1", "A2", "A3", "A4"]}) == (["Drug"], False)
    # A plate added later gives the sample more wells; that is still the same sample.
    assert follow_wells("Drug.2", BEFORE, {"Drug.2": ["A3", "A4", "P2!A1"]}) == (["Drug.2"], True)
    # Analyses saved before wells were recorded only know names.
    assert follow_wells("Drug.2", {}, {"Drug.2": ["A3"]}) == (["Drug.2"], True)
    assert follow_wells("Drug.2", {}, {"Drug": ["A3"]}) == ([], False)


def record(well, sample, plate=None):
    return {"run_id": "R", "sheet": "S", "well": well, "sample": sample, "assay": "T", "plate": plate}


def key(sample):
    return json.dumps(["R", sample], separators=(",", ":"))


NOTE = {"condition": "Scrambled 50 nM", "series": "Scrambled 50 nM", "timepoint": None, "time_unit": "day", "concentration_nm": 50,
        "cell_line": "HeLa", "confluency": None, "role": "biological", "replicate": "1", "biological_unit_id": "flask 1"}


def renamed(records, names):
    return [{**r, "sample": names.get(r["well"], r["sample"])} for r in records]


def test_new_cultures_take_the_condition_their_wells_had():
    before = [record("A1", "Scr"), record("A2", "Scr")]
    after = renamed(before, {"A1": "Scr.1", "A2": "Scr.2"})
    saved = carried_annotations(before, after, {"sample_instances": {key("Scr"): NOTE}})
    assert saved[key("Scr.2")]["condition"] == "Scrambled 50 nM" and saved[key("Scr.2")]["cell_line"] == "HeLa"
    # A replicate number and a biological unit belong to one culture, never to all of them.
    assert saved[key("Scr.2")]["replicate"] == "2" and saved[key("Scr.2")]["biological_unit_id"] == ""
    # And back: the shared name keeps what the cultures agreed on.
    back = carried_annotations(after, before, {"sample_instances": saved})
    assert back[key("Scr")]["condition"] == "Scrambled 50 nM"


def test_cultures_with_different_conditions_are_not_joined_silently():
    before = [record("A1", "Scr.1"), record("A2", "Scr.2")]
    after = renamed(before, {"A1": "Scr", "A2": "Scr"})
    with pytest.raises(ValueError, match="Scr.*different conditions"):
        carried_annotations(before, after, {"sample_instances": {key("Scr.1"): NOTE}})


def test_an_old_annotation_does_not_return_with_a_reused_name():
    before = [record("A1", "Scr"), record("A2", "Scr")]
    after = renamed(before, {"A1": "Scr.1", "A2": "Scr.2"})
    assert carried_annotations(before, after, {"sample_instances": {key("Scr.2"): NOTE}}) == {}


def test_a_new_plate_with_the_same_cultures_keeps_their_annotation():
    before = [record("A1", "Scr.1", "P1"), record("A1", "Scr", "P2")]
    after = [before[0], {**before[1], "sample": "Scr.1"}]
    assert carried_annotations(before, after, {"sample_instances": {key("Scr.1"): NOTE}}) == {key("Scr.1"): NOTE}


# --- through the API ----------------------------------------------------------------------------------

@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "DB_PATH", tmp_path / "qpcr.db")
    monkeypatch.setattr(api, "UPLOAD_DIR", tmp_path)
    api.init_db()
    return TestClient(api.app)


def shared_name_csv(delta, cultures=3):
    """Every condition is a 2-row band per gene; each culture is a 2 x 2 square."""
    lines = ["Well,Sample Name,Target Name,CT"]
    for g, reference in enumerate([False, True]):
        for i, (condition, value) in enumerate(delta.items()):
            for culture in range(cultures):
                for r in range(2):
                    for c in range(2):
                        ct = 18 + (0 if reference else value + (culture - 1) * .4) + r * .02 + c * .03
                        lines.append(f"{chr(65 + g * 4 + (i // 4) * 2 + r)}{(i % 4) * 6 + culture * 2 + c + 1},{condition},{'GAPDH' if reference else 'T'},{ct:.3f}")
    return "\n".join(lines).encode()


@pytest.fixture()
def imported(client):
    def load(delta):
        project = client.post("/api/projects", json={"name": "P"}).json()["id"]
        created = client.post(f"/api/projects/{project}/upload", files={"files": ("x.csv", shared_name_csv(delta), "text/csv")}).json()
        path = f"/api/projects/{project}/experiments/{created['id']}"
        return path, client.get(path).json()
    return load


def request(experiment, own, **changes):
    groups = {r["sample"]: analysis_group(experiment["sample_instances"][r["sample_instance_id"]]) for r in experiment["raw_records"]}
    return {"target_assay": "T", "target_assays": ["T"], "reference_assays": ["GAPDH"], "run_id": experiment["parsed_summary"]["runs"][0]["id"],
            "sample_groups": groups, "comparison_controls": {c: sorted(n for n in groups if groups[n] == o) for c, o in own.items()}, **changes}


def folds(result):
    return {s["sample"]: round(s["fold_change"], 2) for s in result["samples"] if s["fold_change"] is not None}


def test_recalculating_after_moving_one_sample_keeps_the_right_control(client, imported):
    path, experiment = imported({"siA": 4, "siB": 4, "ScrA": 6, "ScrB": 9})
    first = client.post(path + "/analyze-batch", json=request(experiment, SAVED)).json()["results"][0]
    moved = next(k for k in experiment["sample_instances"] if "siB.3" in k)
    assert client.patch(path + "/sample-instances", json={moved: {**experiment["sample_instances"][moved], "condition": "siA", "series": "siA"}}).status_code == 200
    rebuilt = client.post(path + "/rebuild").json()
    assert not rebuilt["errors"]
    after = {s["sample"]: s for s in rebuilt["results"][0]["samples"]}
    assert after["siA.1"]["baseline_samples"] == reps("ScrA")
    assert after["siB.3"]["baseline_samples"] == reps("ScrA")
    assert folds(rebuilt["results"][0])["siA.1"] == folds(first)["siA.1"]


def split(client, path, experiment, sample, wells_per_culture):
    changed = client.post(path + "/replicate-splits", json={"run_id": experiment["parsed_summary"]["runs"][0]["id"], "samples": [sample],
                                                            "wells_per_culture": wells_per_culture})
    assert changed.status_code == 200, changed.text
    return changed.json()


def wells_of(experiment, *samples):
    return {r["well"] for r in experiment["raw_records"] if r["sample"] in samples}


def test_an_excluded_culture_stays_excluded_when_the_split_changes(client, imported):
    path, experiment = imported({"Drug": 4, "Scr": 6})
    out = wells_of(experiment, "Drug.2")
    payload = request(experiment, {"Drug": "Scr", "Scr": "Scr"}, excluded_samples=["Drug.2"], exclusion_reasons={"Drug.2": "contaminated culture"})
    payload["comparison_controls"] = {"Drug": reps("Scr"), "Scr": reps("Scr")}
    assert client.post(path + "/analyze-batch", json=payload).status_code == 200
    halves = split(client, path, experiment, "Drug", 2)
    result = client.post(path + "/rebuild").json()["results"][0]
    assert wells_of(halves, *result["excluded_samples"]) == out
    assert set(result["exclusion_reasons"].values()) == {"contaminated culture"}
    # Six wells per culture mix excluded and other wells: the workbench asks instead of guessing.
    split(client, path, experiment, "Drug", 6)
    unclear = client.post(path + "/rebuild").json()
    assert not unclear["results"] and "Drug.2" in unclear["errors"][0]["reason"] and "excluded" in unclear["errors"][0]["reason"]


def test_a_control_that_was_split_again_is_used_whole(client, imported):
    path, experiment = imported({"Drug": 4, "Scr": 6})
    client.post(path + "/analyze-batch", json=request(experiment, {"Drug": "Scr", "Scr": "Scr"}))
    split(client, path, experiment, "Scr", 2)
    rebuilt = client.post(path + "/rebuild").json()
    assert not rebuilt["errors"], rebuilt["errors"]
    assert next(s for s in rebuilt["results"][0]["samples"] if s["sample"] == "Drug.1")["baseline_samples"] == reps("Scr", 6)


def test_conditions_entered_by_hand_survive_another_split_and_its_undo(client, imported):
    path, experiment = imported({"Drug": 4, "Scr": 6})
    note = {k: {**v, "condition": "Scrambled 50 nM", "series": "Scrambled 50 nM", "concentration_nm": 50} for k, v in experiment["sample_instances"].items() if "Scr" in k}
    assert client.patch(path + "/sample-instances", json=note).status_code == 200
    changed = split(client, path, experiment, "Scr", 2)
    found = {json.loads(k)[1]: v for k, v in changed["sample_instances"].items()}
    assert {found[name]["condition"] for name in reps("Scr", 6)} == {"Scrambled 50 nM"}
    assert found["Scr.6"]["concentration_nm"] == 50 and found["Scr.6"]["replicate"] == "6"
    undone = client.delete(path + "/replicate-splits", params={"run_id": experiment["parsed_summary"]["runs"][0]["id"]}).json()
    assert {json.loads(k)[1]: v["condition"] for k, v in undone["sample_instances"].items()} == {"Drug": "Drug", "Scr": "Scrambled 50 nM"}


def test_wells_without_a_name_cannot_be_split(client, imported):
    path, experiment = imported({"Drug": 4, "Scr": 6})
    refused = client.post(path + "/replicate-splits", json={"run_id": experiment["parsed_summary"]["runs"][0]["id"], "samples": ["Unassigned sample"]})
    assert refused.status_code == 422 and "no sample name" in refused.json()["detail"]


def forget_wells(path):
    """The saved analysis as an earlier version of the workbench stored it, without the wells of each sample."""
    with api.get_db() as conn:
        for table, column in (("analysis_versions", "result_json"), ("experiments", "analysis_result")):
            for row in conn.execute(f"SELECT id, {column} AS result FROM {table}").fetchall():
                result = {k: v for k, v in json.loads(row["result"] or "{}").items() if k != "sample_wells"}
                conn.execute(f"UPDATE {table} SET {column}=? WHERE id=?", (json.dumps(result), row["id"]))


@pytest.fixture()
def saved_by_an_earlier_version(client, imported):
    path, experiment = imported({"Drug": 4, "Scr": 6})
    payload = request(experiment, {}, excluded_samples=["Drug.3"], exclusion_reasons={"Drug.3": "contaminated culture"},
                      comparison_controls={"Drug": reps("Scr", 2), "Scr": reps("Scr", 2)})
    assert client.post(path + "/analyze-batch", json=payload).status_code == 200
    forget_wells(path)
    return path, experiment


def test_an_analysis_without_recorded_wells_is_recalculated_while_the_names_are_the_same(client, saved_by_an_earlier_version):
    path, _ = saved_by_an_earlier_version
    rebuilt = client.post(path + "/rebuild").json()
    assert not rebuilt["errors"], rebuilt["errors"]
    assert rebuilt["results"][0]["excluded_samples"] == ["Drug.3"]


def test_an_analysis_without_recorded_wells_asks_again_once_names_moved(client, saved_by_an_earlier_version):
    """After another split Drug.3 still exists, but on other wells: excluding those would be wrong and unnoticed."""
    path, experiment = saved_by_an_earlier_version
    split(client, path, experiment, "Drug", 2)
    rebuilt = client.post(path + "/rebuild").json()
    assert not rebuilt["results"] and "Drug.3" in rebuilt["errors"][0]["reason"]
    # The setup screen gets the same answer: these wells are not known.
    versions = client.get(path + "/analyses").json()
    held = {well for wells in versions[0]["result"]["sample_wells"].values() for well in wells}
    assert held and not held & {f"{r['sheet']}!{r['well']}" for r in experiment["raw_records"]}
    assert client.get(path).json()["analysis_result"]["sample_wells"] == versions[0]["result"]["sample_wells"]


def test_confirming_the_replicates_does_not_make_old_analyses_unclear(client, saved_by_an_earlier_version):
    path, experiment = saved_by_an_earlier_version
    run = experiment["parsed_summary"]["runs"][0]["id"]
    assert client.post(path + "/replicate-splits/confirm", json={"run_id": run}).status_code == 200
    assert not client.post(path + "/rebuild").json()["errors"]
