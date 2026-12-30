"""Cultures of two cell lines are never one condition, and are not compared across lines unnoticed."""
import pytest
from fastapi.testclient import TestClient

import backend.app as api
from backend.qpcr_engine.calculations import summarize_results
from backend.qpcr_engine.contexts import requires_context_review, with_context
from backend.qpcr_engine.sample_metadata import analysis_group

# The same cases as in frontend/tests/contextNames.test.mjs: both sides must name a condition alike.
NAMES = [
    ("p21 50 nM", "HeLa", None, "HeLa · p21 50 nM"),
    ("p21", "HeLa", "80%", "HeLa · 80% confluency · p21"),
    ("p21", "HeLa", "80", "HeLa · 80% confluency · p21"),
    ("p21", None, "80 % confluent", "80% confluency · p21"),
    ("p21", None, "overgrown", "overgrown · p21"),
    ("MK_IMR90_p21", "IMR-90", None, "MK_IMR90_p21"),
    ("HeLa · p21", "HeLa", None, "HeLa · p21"),
    ("HeLaS3 p21", "HeLa", None, "HeLa · HeLaS3 p21"),
    ("x_confluency_100% p21", None, "100%", "x_confluency_100% p21"),
    ("confluent p21 80 nM + sc 100 nM", None, "80%", "80% confluency · confluent p21 80 nM + sc 100 nM"),
    ("80 % confluent p21", None, "80%", "80 % confluent p21"),
    ("p21", "  ", None, "p21"),
    ("p21", None, None, "p21"),
]
LINES = {"HeLa": 0, "HEK293": 5}
DELTA = {"p21": 4, "scr": 8}


@pytest.mark.parametrize("label,line,confluency,expected", NAMES)
def test_a_separately_recorded_cell_line_is_part_of_the_name(label, line, confluency, expected):
    metadata = {"cell_line": line, "confluency": confluency}
    assert with_context(label, metadata) == expected
    assert with_context(expected, metadata) == expected


# As in contextNames.test.mjs: "D283" is a cell line, not day 283.
TIMED = [("p21", "D283", "D283 · p21 · Day 2"), ("p21", "hCMEC/D3", "hCMEC/D3 · p21 · Day 2"), ("p21 day 2", "HeLa", "HeLa · p21 · Day 2"),
         ("day 2", "D341", "D341 · Day 2"), ("HeLa p21 48h", "HeLa", "HeLa p21 · Day 2")]


@pytest.mark.parametrize("condition,line,expected", TIMED)
def test_a_cell_line_is_not_read_as_a_time_point(condition, line, expected):
    assert analysis_group(annotation(condition, line, timepoint=2)) == expected


def annotation(condition, line, replicate="1", **changes):
    return {"condition": condition, "series": condition, "timepoint": None, "time_unit": "day", "replicate": replicate,
            "cell_line": line, "confluency": None, "concentration_nm": None, "role": "biological", "biological_unit_id": "", **changes}


def data(lines=LINES):
    metadata = {f"{line}{condition}{n}": annotation(condition, line, str(n)) for line in lines for condition in DELTA for n in (1, 2, 3)}
    records = [{"run_id": "R", "sample": name, "assay": assay, "well": name + assay, "row_number": 0, "sheet": "S", "status": "detected",
                "ct": 18 + (DELTA[m["condition"]] + lines[m["cell_line"]] + (int(m["replicate"]) - 2) * .2 if assay == "T" else 0)}
               for name, m in metadata.items() for assay in ("T", "REF")]
    return records, metadata


def calculate(control_line=None, groups=None, controls=None):
    records, metadata = data()
    groups = groups or {name: analysis_group(m) for name, m in metadata.items()}
    of = lambda line: [name for name, m in metadata.items() if m["condition"] == "scr" and m["cell_line"] == line]
    controls = controls or {groups[name]: of(control_line if control_line and m["condition"] == "p21" else m["cell_line"]) for name, m in metadata.items()}
    return summarize_results(records, "T", ["REF"], run_id="R", comparison_controls=controls, sample_groups=groups, sample_metadata=metadata)


def test_each_cell_line_has_its_own_conditions_and_control():
    result = calculate()
    assert {g["condition"]: g["n"] for g in result["statistics"]["groups"]} == {"HeLa · p21": 3, "HeLa · scr": 3, "HEK293 · p21": 3, "HEK293 · scr": 3}
    assert {round(s["fold_change"]) for s in result["samples"] if "p21" in s["sample"] and s["sample"].endswith("2")} == {16}
    assert not result["comparison_warnings"]


def test_a_control_of_another_cell_line_is_allowed_with_a_warning():
    result = calculate(control_line="HeLa", controls={
        "HeLa · p21": ["HeLascr1", "HeLascr2", "HeLascr3"], "HeLa · scr": ["HeLascr1", "HeLascr2", "HeLascr3"],
        "HEK293 · p21": ["HeLascr1", "HeLascr2", "HeLascr3"], "HEK293 · scr": ["HEK293scr1", "HEK293scr2", "HEK293scr3"]})
    assert result["comparison_warnings"] == ["HEK293 · p21 (HEK293) is compared with HeLa · scr (HeLa), another cell line."]


@pytest.mark.parametrize("dose", [None, 50])
def test_one_control_for_all_conditions_gives_the_same_warning(dose):
    records, metadata = data()
    metadata = {name: {**m, "concentration_nm": dose} for name, m in metadata.items()}
    scr = [name for name, m in metadata.items() if m["condition"] == "scr" and m["cell_line"] == "HeLa"]
    result = summarize_results(records, "T", ["REF"], run_id="R", baseline_samples=scr, sample_groups={name: analysis_group(m) for name, m in metadata.items()}, sample_metadata=metadata)
    assert any("HEK293" in w and "(HeLa), another cell line." in w for w in result["comparison_warnings"]), result["comparison_warnings"]


def test_one_condition_with_two_cell_lines_is_calculated_with_a_warning_and_asks_for_review():
    records, metadata = data()
    scr = [name for name, m in metadata.items() if m["condition"] == "scr"]
    result = calculate(groups={name: m["condition"] for name, m in metadata.items()}, controls={"p21": scr, "scr": scr})
    assert "p21 puts cultures of HEK293 and HeLa together. Give each cell line its own condition." in result["comparison_warnings"]
    saved = {**result, "sample_metadata": metadata}
    assert requires_context_review(saved)
    assert not requires_context_review({**calculate(), "sample_metadata": metadata})
    assert not requires_context_review(None)


def test_one_control_for_everything_must_come_from_one_cell_line():
    records, metadata = data()
    scr = [name for name, m in metadata.items() if m["condition"] == "scr"]
    with pytest.raises(ValueError, match="control samples come from HEK293 and HeLa"):
        summarize_results(records, "T", ["REF"], run_id="R", baseline_samples=scr, sample_groups={}, sample_metadata=metadata)


@pytest.fixture()
def saved(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "DB_PATH", tmp_path / "qpcr.db", raising=False)
    monkeypatch.setattr(api, "UPLOAD_DIR", tmp_path, raising=False)
    api.init_db()
    client = TestClient(api.app)
    project = client.post("/api/projects", json={"name": "P"}).json()["id"]
    lines = ["Well,Sample Name,Target Name,CT"]
    for i, (name, delta) in enumerate((f"{x}{c}.{n}", DELTA[c] + LINES[line] + n * .2) for line, x in (("HeLa", "a_"), ("HEK293", "b_")) for c in DELTA for n in (1, 2, 3)):
        lines += [f"A{i + 1},{name},T,{18 + delta}", f"B{i + 1},{name},GAPDH,18"]
    created = client.post(f"/api/projects/{project}/upload", files={"files": ("x.csv", "\n".join(lines).encode(), "text/csv")}).json()
    return client, f"/api/projects/{project}/experiments/{created['id']}"


def annotate(client, path, line_of):
    experiment = client.get(path).json()
    changes = {key: {**m, "condition": m["condition"][2:], "series": m["series"][2:], "cell_line": line_of(m["condition"])} for key, m in experiment["sample_instances"].items()}
    changed = client.patch(path + "/sample-instances", json=changes)
    assert changed.status_code == 200, changed.text
    return client.get(path).json()


def names(experiment):
    return {r["sample"]: analysis_group(experiment["sample_instances"][r["sample_instance_id"]]) for r in experiment["raw_records"]}


def analyse(client, path, experiment, own):
    groups = names(experiment)
    body = {"target_assay": "T", "target_assays": ["T"], "reference_assays": ["GAPDH"], "run_id": experiment["parsed_summary"]["runs"][0]["id"], "sample_groups": groups,
            "comparison_controls": {c: sorted(n for n in groups if groups[n] == o) for c, o in own.items()}}
    return client.post(path + "/analyze-batch", json=body)


def test_recalculating_after_the_cell_lines_were_filled_in_never_pools_them(saved):
    client, path = saved
    experiment = annotate(client, path, lambda _: None)
    assert analyse(client, path, experiment, {"p21": "scr", "scr": "scr"}).status_code == 200
    experiment = client.get(path).json()
    changes = {key: {**m, "cell_line": "HeLa" if '"a_' in key else "HEK293"} for key, m in experiment["sample_instances"].items()}
    client.patch(path + "/sample-instances", json=changes)
    rebuilt = client.post(path + "/rebuild").json()
    assert not rebuilt["results"] and "no longer clear what each one is compared with" in rebuilt["errors"][0]["reason"]
    own = {f"{line} · {c}": f"{line} · scr" for line in LINES for c in DELTA}
    result = analyse(client, path, client.get(path).json(), own).json()["results"][0]
    assert {g["condition"] for g in result["statistics"]["groups"]} == set(own)
    assert not client.post(path + "/rebuild").json()["errors"]


def test_a_result_from_before_this_rule_gets_the_new_names_when_it_is_recalculated(saved):
    client, path = saved
    experiment = annotate(client, path, lambda _: "HeLa")
    groups = {name: label.removeprefix("HeLa · ") for name, label in names(experiment).items()}
    scr = sorted(n for n in groups if groups[n] == "scr")
    body = {"target_assay": "T", "target_assays": ["T"], "reference_assays": ["GAPDH"], "run_id": experiment["parsed_summary"]["runs"][0]["id"],
            "sample_groups": groups, "comparison_controls": {"p21": scr, "scr": scr}}
    assert client.post(path + "/analyze-batch", json=body).status_code == 200
    rebuilt = client.post(path + "/rebuild").json()
    assert not rebuilt["errors"]
    assert {g["condition"] for g in rebuilt["results"][0]["statistics"]["groups"]} == {"HeLa · p21", "HeLa · scr"}
