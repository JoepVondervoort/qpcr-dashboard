"""One name on the wells of several cultures: splitting it into replicates, correcting it and undoing it."""
import pytest

from backend.qpcr_engine.layout import layout_checks
from backend.qpcr_engine.replicate_split import (active_splits, apply_splits, confirm_splits, suggest_splits, undo_splits)
from backend.qpcr_engine.sample_roles import is_technical_control

NOW = "2026-12-28T12:00:00+00:00"
CONDITIONS = ["25 nm p21", "25nm scrmbl", "50 nM p21", "50 nM scrmbl"]


def control(record):
    return is_technical_control(record["sample"])


def well(row, col):
    return f"{chr(65 + row)}{col + 1}"


def record(name, sample, assay, ct, number=0, **extra):
    return {"run_id": "R", "sheet": "S", "row_number": number, "well": name, "sample": sample, "assay": assay,
            "ct": ct, "status": "detected" if ct is not None else "undetermined", "omit": False, **extra}


def plate(cultures=3, conditions=CONDITIONS, assays=("CDKN1A", "gapdh"), **extra):
    """Each condition on a 2-row band per gene: every culture is a 2 x 2 square, half a cycle from the next."""
    records = []
    for g, assay in enumerate(assays):
        for i, condition in enumerate(conditions):
            for culture in range(cultures):
                for r in range(2):
                    for c in range(2):
                        name = well(g * 2 + r, i * cultures * 2 + culture * 2 + c)
                        records.append(record(name, condition, assay, 20 + culture * .5 + r * .02 + c * .03, len(records), **extra))
    return records


def names(records, assay="CDKN1A"):
    return {r["well"]: r["sample"] for r in records if r["assay"] == assay}


def test_twelve_wells_become_three_cultures_of_four_wells_by_position():
    records = plate()
    suggestions = suggest_splits(records, control)
    assert [s["sample"] for s in suggestions] == sorted(CONDITIONS)
    assert {(s["cultures"], s["wells_per_culture"], tuple(s["shape"])) for s in suggestions} == {(3, 4, (2, 2))}
    updated, metadata = apply_splits(records, {}, suggestions, control, NOW)
    first = names(updated)
    assert {first[w] for w in ["A1", "A2", "B1", "B2"]} == {"25 nm p21.1"}
    assert {first[w] for w in ["A3", "A4", "B3", "B4"]} == {"25 nm p21.2"}
    assert {first[w] for w in ["A5", "A6", "B5", "B6"]} == {"25 nm p21.3"}
    # The same culture has the same number in every gene.
    assert names(updated, "gapdh")["C3"] == "25 nm p21.2"
    assert not layout_checks(updated, control)
    assert metadata["context_revision"] == 1
    assert metadata["audit_events"][0]["action"] == "replicates_split"


def test_input_records_and_metadata_are_not_changed():
    records, metadata = plate(), {"context_revision": 4}
    before = [dict(r) for r in records]
    apply_splits(records, metadata, suggest_splits(records, control), control, NOW)
    assert records == before and metadata == {"context_revision": 4}


def test_the_wells_per_culture_can_be_changed_afterwards():
    records, metadata = apply_splits(plate(), {}, suggest_splits(plate(), control), control, NOW)
    pairs = suggest_splits(records, control, metadata, wells_per_culture=2, samples=["25 nm p21"], run_id="R", plate=None)
    assert [(s["cultures"], s["wells_per_culture"]) for s in pairs] == [(6, 2)]
    updated, changed = apply_splits(records, metadata, pairs, control, NOW)
    assert len({n for n in names(updated).values() if n.startswith("25 nm p21")}) == 6
    # Other conditions keep their split, and one condition is never listed twice.
    assert sorted(s["sample"] for s in active_splits(updated, changed)) == sorted(CONDITIONS)
    assert next(s for s in active_splits(updated, changed) if s["sample"] == "25 nm p21")["wells_per_culture"] == 2


@pytest.mark.parametrize("wells_per_culture", [5, 7])
def test_wells_that_do_not_divide_evenly_are_left_for_the_scientist(wells_per_culture):
    records = plate()
    assert suggest_splits(records, control, {}, wells_per_culture=wells_per_culture) == []
    assert all(c["blocking"] for c in layout_checks(records, control))


def test_an_uneven_name_is_left_while_the_others_are_split():
    records = [r for r in plate() if not (r["sample"] == "25 nm p21" and r["well"] == "A1")]
    assert "25 nm p21" not in {s["sample"] for s in suggest_splits(records, control)}
    assert len(suggest_splits(records, control)) == 3


def test_the_split_is_an_assumption_until_confirmed():
    records, metadata = apply_splits(plate(), {}, suggest_splits(plate(), control), control, NOW)
    assert not any(s["confirmed"] for s in active_splits(records, metadata))
    confirmed = confirm_splits(records, metadata, "R", NOW)
    assert all(s["confirmed"] for s in active_splits(records, confirmed))
    # Confirming says nothing new about the wells, so saved results stay up to date.
    assert confirmed["context_revision"] == metadata["context_revision"]
    # Changing the split withdraws the confirmation of that condition only.
    again = suggest_splits(records, control, confirmed, wells_per_culture=2, samples=["25 nm p21"], run_id="R", plate=None)
    changed_records, changed = apply_splits(records, confirmed, again, control, NOW)
    assert {s["sample"]: s["confirmed"] for s in active_splits(changed_records, changed)} == {
        "25 nm p21": False, "25nm scrmbl": True, "50 nM p21": True, "50 nM scrmbl": True}


def test_moving_a_well_by_hand_withdraws_the_confirmation():
    records, metadata = apply_splits(plate(), {}, suggest_splits(plate(), control), control, NOW)
    metadata = confirm_splits(records, metadata, "R", NOW)
    moved = [{**r, "sample": "25 nm p21.3"} if r["well"] == "A1" else r for r in records]
    split = next(s for s in active_splits(moved, metadata) if s["sample"] == "25 nm p21")
    assert split["edited"] is True and split["confirmed"] is False
    assert next(s for s in active_splits(moved, confirm_splits(moved, metadata, "R", NOW)) if s["sample"] == "25 nm p21")["confirmed"] is True


def test_undo_restores_the_shared_name_also_when_the_scientist_gave_it():
    named = [{**r, "sample": "p21 low", "instrument_sample": r["sample"]} if r["sample"] == "25 nm p21" else r for r in plate()]
    records, metadata = apply_splits(named, {}, suggest_splits(named, control), control, NOW)
    restored, undone = undo_splits(records, metadata, "R", control, NOW)
    assert restored == named
    assert active_splits(restored, undone) == []
    with pytest.raises(LookupError):
        undo_splits(restored, undone, "R", control, NOW)


def test_undo_keeps_a_well_the_scientist_gave_another_name():
    records, metadata = apply_splits(plate(), {}, suggest_splits(plate(), control), control, NOW)
    renamed = [{**r, "sample": "outlier"} if r["well"] == "A1" else r for r in records]
    restored, _ = undo_splits(renamed, metadata, "R", control, NOW)
    assert names(restored)["A1"] == "outlier" and names(restored)["A2"] == "25 nm p21"


def test_names_already_confirmed_as_one_sample_and_controls_are_not_split():
    records = plate()
    wells = sorted({r["well"] for r in records if r["sample"] == "25 nm p21"}, key=lambda w: (w[0], int(w[1:])))
    metadata = {"layout_confirmations": [{"run_id": "R", "plate": None, "sample": "25 nm p21", "wells": wells}]}
    assert "25 nm p21" not in {s["sample"] for s in suggest_splits(records, control, metadata)}
    water = [*records, *(record(f"P{n}", "H2O", "CDKN1A", None, 900 + n) for n in range(1, 9))]
    assert "H2O" not in {s["sample"] for s in suggest_splits(water, control)}


def test_one_placeholder_for_the_whole_plate_is_not_read_as_replicates():
    records = [{**r, "sample": "Rb005"} for r in plate()]
    assert suggest_splits(records, control) == []


def test_a_split_never_joins_an_existing_sample():
    records = [*plate(), record("P1", "25 nm p21.1", "CDKN1A", 20.0, 999)]
    split = next(s for s in suggest_splits(records, control) if s["sample"] == "25 nm p21")
    assert "25 nm p21.1" not in split["wells"].values()


def test_the_block_shape_follows_the_plate():
    rows = []
    for i, condition in enumerate(["A", "B"]):
        for culture in range(3):
            for c in range(4):
                rows.append(record(well(culture, i * 4 + c), condition, "T", 20 + culture, len(rows)))
    split = suggest_splits(rows, control)[0]
    assert tuple(split["shape"]) == (1, 4)
    assert {split["wells"][w] for w in ["B1", "B2", "B3", "B4"]} == {"A.2"}


def test_cultures_with_close_cts_say_the_layout_was_assumed_from_position():
    flat = [{**r, "ct": 20.0} for r in plate()]
    assert all("position" in s["basis"] for s in suggest_splits(flat, control))


def test_a_placeholder_next_to_unnamed_wells_is_still_a_placeholder():
    """mv01: "mv01 1_12" on every sample well, and wells without a name."""
    records = [*({**r, "sample": "mv01 1_12"} for r in plate()), record("P1", "Unassigned sample", "CDKN1A", None, 999)]
    assert suggest_splits(records, control) == []


def test_names_that_already_count_replicates_are_only_split_on_request():
    records = plate(cultures=2, conditions=["Scr.1", "Scr.2"])
    assert suggest_splits(records, control) == []
    asked = suggest_splits(records, control, samples=["Scr.1"], run_id="R", plate=None)
    assert set(asked[0]["wells"].values()) == {"Scr.1.1", "Scr.1.2"}


def test_many_cultures_under_one_name_are_offered_but_not_assumed():
    many, few = plate(cultures=8, conditions=["A"], assays=("T",)), plate(cultures=2, conditions=["B"], assays=("U",))
    shifted = [{**r, "well": "H" + r["well"][1:] if r["well"][0] == "A" else "I" + r["well"][1:]} for r in few]
    assert {s["sample"]: s["clear"] for s in suggest_splits([*many, *shifted], control)} == {"A": False, "B": True}


def square(seed_cts, conditions=("A", "B")):
    """4 x 4 wells per condition: 2 x 2 squares, rows and columns of four all fit."""
    return [record(well(r, i * 4 + c), condition, "T", seed_cts(condition, r, c), 0) for i, condition in enumerate(conditions) for r in range(4) for c in range(4)]


def test_one_plate_is_read_with_one_arrangement():
    """Choosing per condition by Ct would group wells of different cultures by chance."""
    noisy = square(lambda condition, r, c: 20 + ((r // 2) * 2 + c // 2 if condition == "A" else r) * .5)
    shapes = {tuple(s["shape"]) for s in suggest_splits(noisy, control)}
    assert len(shapes) == 1


def test_the_cts_decide_between_arrangements_only_when_they_are_clear():
    assert {tuple(s["shape"]) for s in suggest_splits(square(lambda _, r, c: 20 + r), control)} == {(1, 4)}
    assert {tuple(s["shape"]) for s in suggest_splits(square(lambda _, r, c: 20 + r * .02), control)} == {(2, 2)}


def test_other_arrangements_that_fit_are_named_and_can_be_chosen():
    records = square(lambda *_: 20.0)
    split = suggest_splits(records, control)[0]
    assert tuple(split["shape"]) == (2, 2) and [tuple(s) for s in split["other_shapes"]] == [(1, 4), (4, 1)]
    rows = suggest_splits(records, control, samples=["A"], run_id="R", plate=None, shape=(1, 4))[0]
    assert tuple(rows["shape"]) == (1, 4) and {rows["wells"][w] for w in ["A1", "A2", "A3", "A4"]} == {"A.1"}
    # Twelve wells in two rows fit one way only.
    assert suggest_splits(plate(), control)[0]["other_shapes"] == []


def test_splits_saved_before_arrangements_were_listed_still_open():
    records, metadata = apply_splits(plate(), {}, suggest_splits(plate(), control), control, NOW)
    older = {**metadata, "replicate_splits": [{k: v for k, v in s.items() if k != "other_shapes"} for s in metadata["replicate_splits"]]}
    assert active_splits(records, older)[0]["other_shapes"] == []
