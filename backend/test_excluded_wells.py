"""Wells the scientist excluded: a control culture without them no longer stops the comparison."""
from statistics import mean

import pytest

from backend.qpcr_engine.calculations import summarize_results
from backend.qpcr_engine.review import measurement_id
from backend.test_analysis_v2 import prepare_batch_experiment
from backend.test_detection import time_course, wells

CTS = {("ctrl.1", "T"): 28.0, ("ctrl.2", "T"): 28.4, ("ctrl.3", "T"): 27.8, ("drug.1", "T"): 25.0, ("drug.2", "T"): 25.2, ("drug.3", "T"): 24.9,
       **{(f"{name}.{n}", "REF"): 18 + n / 10 for name in ("ctrl", "drug") for n in (1, 2, 3)},
       **{(f"{name}.{n}", "REF2"): 21 + n / 10 for name in ("ctrl", "drug") for n in (1, 2, 3)}}
CONTROLS = [f"ctrl.{n}" for n in (1, 2, 3)]
GROUPS = {sample: sample[:-2] for sample, _ in CTS}


def plate(*failed):
    """Two wells per culture and gene; the (sample, gene) pairs in `failed` gave no Ct."""
    return [r for (sample, assay), ct in CTS.items() for r in wells(sample, assay, *([None] * 2 if (sample, assay) in failed else [ct, ct]))]


def excluding(records, *pairs):
    return {measurement_id(r): "mastermix only" for r in records if (r["sample"], r["assay"]) in pairs}


def calculate(records, excluded=(), references=("REF",), **changes):
    settings = dict(sample_groups=GROUPS, comparison_controls={"drug": CONTROLS, "ctrl": CONTROLS}, excluded_measurements=excluding(records, *excluded))
    return summarize_results(records, "T", list(references), **{**settings, **changes})


def row(result, sample):
    return next(r for r in result["samples"] if r["sample"] == sample)


def delta(sample):
    return CTS[sample, "T"] - CTS[sample, "REF"]


@pytest.mark.parametrize("gene", ["REF", "T"])
def test_a_control_culture_without_a_ct_stops_the_gene_until_its_wells_are_excluded(gene):
    records = plate(("ctrl.1", gene))
    with pytest.raises(ValueError, match="ctrl.1"):
        calculate(records)
    result = calculate(records, [("ctrl.1", gene)])
    assert result["effective_baseline_samples"] == ["ctrl.2", "ctrl.3"]
    assert row(result, "drug.1")["fold_change"] == pytest.approx(2 ** (mean([delta("ctrl.2"), delta("ctrl.3")]) - delta("drug.1")))
    assert row(result, "ctrl.1")["fold_change"] is None
    assert row(result, "ctrl.1")["result_status"] == "missing_measurement"


def test_excluding_wells_that_gave_a_ct_leaves_their_culture_out_of_the_control_too():
    result = calculate(plate(), [("ctrl.1", "REF")])
    assert row(result, "drug.1")["baseline_samples"] == ["ctrl.2", "ctrl.3"]


def test_the_result_says_which_control_cultures_it_rests_on():
    reference = calculate(plate(("ctrl.1", "REF")), [("ctrl.1", "REF")])["baseline_note"]
    assert reference == "The control uses 2 of its 3 cultures: the REF wells of ctrl.1 were excluded."
    # A target gene is named: the other genes of the same calculation still use every culture.
    target = calculate(plate(("ctrl.1", "T")), [("ctrl.1", "T")])["baseline_note"]
    assert target == "For T the control uses 2 of its 3 cultures: the T wells of ctrl.1 were excluded."


def test_a_reference_mean_never_rests_on_fewer_genes_than_chosen():
    records = plate(("ctrl.1", "REF2"), ("drug.1", "REF2"))
    result = calculate(records, [("ctrl.1", "REF2"), ("drug.1", "REF2")], references=("REF", "REF2"))
    assert row(result, "drug.1")["delta_ct"] is None and row(result, "drug.1")["fold_change"] is None
    assert row(result, "drug.2")["fold_change"] is not None
    assert result["effective_baseline_samples"] == ["ctrl.2", "ctrl.3"]


def test_a_well_without_a_ct_that_was_not_excluded_still_needs_a_decision():
    records = plate(("ctrl.1", "REF"))
    first = next(r for r in records if (r["sample"], r["assay"]) == ("ctrl.1", "REF"))
    with pytest.raises(ValueError, match="no usable Ct for reference gene"):
        calculate(records, excluded_measurements={measurement_id(first): "bubble"})


def test_wells_that_the_instrument_omitted_need_the_same_decision():
    records = [{**r, "omit": (r["sample"], r["assay"]) == ("ctrl.1", "REF")} for r in plate()]
    with pytest.raises(ValueError, match="no usable Ct for reference gene"):
        calculate(records)
    assert calculate(records, [("ctrl.1", "REF")])["effective_baseline_samples"] == ["ctrl.2", "ctrl.3"]


def test_excluding_every_control_culture_is_refused_with_the_reason():
    with pytest.raises(ValueError, match="excluded.*Include"):
        calculate(plate(), [(name, "REF") for name in CONTROLS])


def test_statistics_count_only_the_control_cultures_that_are_used():
    result = calculate(plate(("ctrl.1", "REF")), [("ctrl.1", "REF")], statistics_method="welch")
    comparison = result["statistics"]["comparisons"][0]
    assert (comparison["status"], comparison["n"], comparison["control_n"]) == ("tested", 3, 2)
    control = next(g for g in result["statistics"]["groups"] if g["condition"] == "ctrl")
    assert control["is_baseline"] and (control["n"], control["incomplete_n"]) == (2, 1)


def test_a_gene_that_is_off_at_the_start_still_moves_to_its_first_measurable_day():
    """Excluding the empty wells of every control culture must not take away the later baseline."""
    records, metadata, groups = time_course({0: [(None, None), (None, None)], 7: [(27.0, 27.0), (27.0, 27.0)]})
    empty = {measurement_id(r): "no Ct" for r in records if r["ct"] is None}
    result = summarize_results(records, "TARGET", ["REF"], baseline_samples=["cells_day0.1", "cells_day0.2"], sample_groups=groups,
                               sample_metadata=metadata, excluded_measurements=empty)
    assert result["effective_baseline_samples"] == ["cells_day7.1", "cells_day7.2"]


def test_a_lost_reference_gene_and_a_lost_target_are_told_apart():
    """ctrl.1 drops out through REF. What is left has no T by choice: that is not a control without any reference gene."""
    records = plate()
    pairs = [("ctrl.1", "REF"), ("ctrl.2", "T"), ("ctrl.3", "T")]
    with pytest.raises(ValueError, match="T has no usable Ct in control sample.*ctrl.2, ctrl.3") as error:
        calculate(records, pairs)
    assert "reference gene" not in str(error.value) and "ctrl.1" not in str(error.value)
    # One culture with both is enough.
    assert calculate(records, pairs[:2])["effective_baseline_samples"] == ["ctrl.3"]


def test_a_gene_that_is_off_in_the_remaining_controls_still_moves_to_its_first_measurable_day():
    records, metadata, groups = time_course({0: [(None, None), (None, None)], 7: [(27.0, 27.0), (27.0, 27.0)]})
    gone = {measurement_id(r): "no Ct" for r in records if (r["sample"], r["assay"]) in {("cells_day0.1", "REF"), ("cells_day0.2", "TARGET")}}
    result = summarize_results(records, "TARGET", ["REF"], baseline_samples=["cells_day0.1", "cells_day0.2"], sample_groups=groups,
                               sample_metadata=metadata, excluded_measurements=gone)
    assert result["effective_baseline_samples"] == ["cells_day7.1", "cells_day7.2"]
    # The chosen control is not used at all here, so nothing is said about how many of its cultures are.
    assert result["baseline_note"].startswith("TARGET has no control culture left at Day 0, because wells were excluded. Fold changes are relative to Day 7")


def test_a_setup_that_was_not_calculated_yet_survives_excluding_wells(tmp_path, monkeypatch):
    api, project, experiment = prepare_batch_experiment(tmp_path, monkeypatch)
    ids = project["id"], experiment["id"]
    detail = api.get_experiment(*ids)
    run, names = detail["raw_records"][0]["run_id"], sorted({r["sample"] for r in detail["raw_records"]})
    saved = api.save_analysis_setup(*ids, api.AnalysisSetupRequest(reference_assays=["R"], baseline_samples=["base.1", "base.2"], run_id=run,
                                                                 sample_groups={name: name.rsplit(".", 1)[0] for name in names}))
    well = detail["raw_records"][0]["measurement_id"]
    changed = api.update_quality_review(*ids, api.QualityReviewRequest(measurement_exclusions={well: "mastermix only"}, note="Excluded 1 well"))
    draft = changed["analysis_setup_drafts"][run]
    assert changed["context_revision"] == saved["context_revision"] + 1 == draft["context_revision"]
    assert {k: v for k, v in draft.items() if k != "context_revision"} == {k: v for k, v in saved["analysis_setup_drafts"][run].items() if k != "context_revision"}
