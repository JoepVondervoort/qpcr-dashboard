"""One sample name on the wells of several cultures: splitting it into biological replicates.

Scientists often give every well of a condition the same name. Those wells are usually separate cultures, each
pipetted into a few qPCR wells (four by default), and one name would count them all as one sample. The split
reads the cultures from the plate position and names them "name.1", "name.2", …. It is an assumption: it is
recorded as such until the scientist confirms it, can be redone with another number of wells per culture, edited
well by well in the plate layout, and undone.
"""
from __future__ import annotations

import math
import re
import statistics
from collections import defaultdict
from typing import Any, Callable, Iterable, NamedTuple

from .carry_over import carried_annotations
from .layout import UNASSIGNED_ASSAY, UNASSIGNED_SAMPLE, apply_layout, placeholder_names, reopened_reviews, well_order

Record = dict[str, Any]
IsControl = Callable[[Record], bool]
Shape = tuple[int, int]
Position = tuple[int, int]

WELLS_PER_CULTURE = 4
MAX_WELLS_PER_CULTURE = 24
MIN_CONDITIONS = 2
# More cultures than this under one name are more likely different samples: offered, never assumed.
MAX_ASSUMED_CULTURES = 6
# Another arrangement than the squarest is read only when its Cts lie clearly closer together: by this factor, and by
# more cycles than pipetting explains.
CLEARLY_CLOSER, PIPETTING_CYCLES = .6, .1
_REPLICATE_ENDING = re.compile(r"\.\d+$", re.ASCII)
# Later Cts scatter by chance, so they say nothing about which wells belong together.
RELIABLE_CT = 32.0
_KEPT = ("run_id", "plate", "sample", "wells", "cultures", "wells_per_culture", "wells_per_gene", "shape", "other_shapes", "basis")


def _position(well: str) -> Position | None:
    row, col, _ = well_order(well)
    return (row - ord("A"), col - 1) if row < 999 else None


def _shapes(size: int) -> list[Shape]:
    """Block shapes of this many wells, the squarest first: replicates are usually pipetted in a compact block."""
    shapes = [(rows, size // rows) for rows in range(1, size + 1) if size % rows == 0]
    return sorted(shapes, key=lambda shape: (abs(shape[0] - shape[1]), shape[0]))


def _tile(wells: set[Position], shape: Shape) -> list[list[Position]] | None:
    """The wells as whole blocks of this shape, in reading order; None when they do not fit exactly."""
    left, blocks = set(wells), []
    while left:
        row, col = min(left)
        block = [(row + r, col + c) for r in range(shape[0]) for c in range(shape[1])]
        if not left.issuperset(block):
            return None
        blocks.append(block)
        left -= set(block)
    return blocks


def _spread(blocks: list[list[Position]], cts: dict[Position, float]) -> float:
    spreads = [statistics.stdev(values) for block in blocks
               if len(values := [cts[p] for p in block if p in cts]) > 1]
    return statistics.median(spreads) if spreads else math.inf


class Tiling(NamedTuple):
    """One way to cut the wells of a name into equal blocks, the same for every gene."""
    spread: float  # How far the Cts within a block lie apart; infinite when that cannot be told.
    blocks: dict[str, list[list[str]]]


def _tilings(genes: dict[str, dict[str, float | None]], size: int) -> dict[Shape, Tiling]:
    """Every block shape that fits every gene, the squarest first."""
    options = {}
    for shape in _shapes(size):
        tiled, spreads = {}, []
        for gene, wells in genes.items():
            places = {_position(well): well for well in wells}
            blocks = None if None in places else _tile(set(places), shape)  # type: ignore[arg-type]
            if blocks is None:
                break
            cts = {p: ct for p, well in places.items() if (ct := wells[well]) is not None and ct <= RELIABLE_CT}
            spreads.append(_spread(blocks, cts))  # type: ignore[arg-type]
            tiled[gene] = [[places[p] for p in block] for block in blocks]
        if len(tiled) == len(genes) and len({len(blocks) for blocks in tiled.values()}) == 1:
            options[shape] = Tiling(_median(spreads), tiled)
    return options


def _median(spreads: Iterable[float]) -> float:
    finite = [s for s in spreads if math.isfinite(s)]
    return statistics.median(finite) if finite else math.inf


def _best_shape(options: list[dict[Shape, Tiling]]) -> Shape | None:
    """One arrangement for the names of a plate: they are pipetted alike.

    Choosing per name would let chance differences in Ct group wells of different cultures. The Cts of all names
    together decide only when they are clearly closer within another arrangement than within the squarest one.
    """
    fits = {shape: sum(shape in option for option in options) for option in options for shape in option}
    if not fits:
        return None
    common = sorted((shape for shape, count in fits.items() if count == max(fits.values())), key=lambda shape: (abs(shape[0] - shape[1]), shape[0]))
    spread = {shape: _median(option[shape].spread for option in options if shape in option) for shape in common}
    squarest, closest = common[0], min(common, key=lambda shape: spread[shape])
    clear = math.isfinite(spread[squarest]) and spread[closest] < min(CLEARLY_CLOSER * spread[squarest], spread[squarest] - PIPETTING_CYCLES)
    return closest if clear else squarest


def _names(sample: str, count: int, taken: set[str]) -> list[str]:
    """"name.1", "name.2", …, skipping numbers another sample already has."""
    names, number = [], 0
    while len(names) < count:
        number += 1
        if f"{sample}.{number}" not in taken:
            names.append(f"{sample}.{number}")
    return names


def _cts_per_gene(records: list[Record]) -> dict[str, dict[str, float | None]]:
    genes: dict[str, dict[str, float | None]] = defaultdict(dict)
    for r in records:
        if r.get("assay") != UNASSIGNED_ASSAY:
            genes[r["assay"]][r["well"]] = None if r.get("omit") else r.get("ct")
    return dict(genes)


def _options(records: list[Record], size: int) -> dict[Shape, Tiling]:
    genes = _cts_per_gene(records)
    uneven = any(len(wells) % size or len(wells) == size and size > 1 for wells in genes.values())
    return {} if not genes or uneven else _tilings(genes, size)


def _split_one(place: tuple[str, str | None], sample: str, options: dict[Shape, Tiling], shape: Shape, taken: set[str]) -> dict[str, Any] | None:
    tiled = options[shape].blocks
    cultures, size = len(next(iter(tiled.values()))), shape[0] * shape[1]
    names = _names(sample, cultures, taken)
    wells: dict[str, str] = {}
    for blocks in tiled.values():
        for name, block in zip(names, blocks):
            if any(wells.get(well, name) != name for well in block):
                return None  # Genes sharing a well disagree about its culture.
            wells = {**wells, **{well: name for well in block}}
    return {"run_id": place[0], "plate": place[1], "sample": sample, "cultures": cultures, "wells_per_culture": size, "wells_per_gene": cultures * size,
            "shape": list(shape), "other_shapes": [list(other) for other in options if other != shape],
            "clear": cultures <= MAX_ASSUMED_CULTURES,
            "basis": "Read from the position on the plate, in the same order for every gene.",
            "wells": dict(sorted(wells.items(), key=lambda item: well_order(item[0])))}


def _current(records: Iterable[Record]) -> dict[tuple[str, str | None, str], str]:
    return {(str(r.get("run_id", "")), r.get("plate"), r["well"]): r["sample"] for r in records}


def _place(split: dict[str, Any]) -> tuple[str, str | None]:
    return split["run_id"], split.get("plate")


def _still_split(split: dict[str, Any], current: dict[tuple[str, str | None, str], str]) -> list[str]:
    names = set(split["wells"].values())
    return [well for well in split["wells"] if current.get((*_place(split), well)) in names]


def active_splits(records: list[Record], metadata: dict[str, Any]) -> list[dict[str, Any]]:
    """Splits whose names are still on the plate, as the wells carry them now.

    A confirmation covers the wells it was given for, so moving a well by hand opens the question again.
    """
    current = _current(records)
    active = []
    for split in (s for s in metadata.get("replicate_splits", []) if isinstance(s, dict)):
        if not _still_split(split, current):
            continue
        now = {well: current.get((*_place(split), well), "") for well in split["wells"]}
        active.append({"other_shapes": [], **{key: split[key] for key in _KEPT if key in split}, "wells": now, "cultures": len({n for n in now.values() if n in set(split["wells"].values())}),
                       "edited": now != split["wells"], "confirmed": split.get("confirmed_wells") == now})
    return active


def _whole_name(records: list[Record], metadata: dict[str, Any], run_id: str | None, plate: str | None, samples: list[str]) -> list[Record]:
    """The records as they were before these conditions were split, so that they can be split differently."""
    current = _current(records)
    back = {(*_place(s), well): s["sample"] for s in metadata.get("replicate_splits", []) if isinstance(s, dict)
            and s["sample"] in samples and _place(s) == (run_id, plate) for well in _still_split(s, current)}
    return [{**r, "sample": back[key]} if (key := (str(r.get("run_id", "")), r.get("plate"), r["well"])) in back else r for r in records]


def _shared_names(members: list[Record], place: tuple[str, str | None], is_control: IsControl, metadata: dict[str, Any]) -> list[str]:
    """The names on one plate that cover several cultures and are not confirmed as one sample."""
    biological = {r["sample"] for r in members if not is_control(r)} - {UNASSIGNED_SAMPLE}
    if len(biological) < MIN_CONDITIONS:
        return []
    confirmed = {(c.get("run_id"), c.get("plate"), c.get("sample"), tuple(c.get("wells", [])))
                 for c in metadata.get("layout_confirmations", []) if isinstance(c, dict)}

    def wells(sample: str) -> tuple[str, ...]:
        return tuple(sorted({r["well"] for r in members if r["sample"] == sample}, key=well_order))
    return sorted(name for name in placeholder_names(members, is_control)
                  if name != UNASSIGNED_SAMPLE and not _REPLICATE_ENDING.search(name) and (*place, name, wells(name)) not in confirmed)


def suggest_splits(records: list[Record], is_control: IsControl, metadata: dict[str, Any] | None = None, *,
                   wells_per_culture: int = WELLS_PER_CULTURE, samples: list[str] | None = None,
                   run_id: str | None = None, plate: str | None = None, shape: Shape | None = None) -> list[dict[str, Any]]:
    """How names on more wells than one culture's would split, per condition.

    With samples, exactly those conditions of one plate, also when they are split already, in the given arrangement if
    there is one. Without, every shared name; a single name for the whole plate is a placeholder and is numbered by
    layout_guess.py instead.
    """
    metadata = metadata or {}
    whole = _whole_name(records, metadata, run_id, plate, samples) if samples else records
    plates: dict[tuple[str, str | None], list[Record]] = defaultdict(list)
    for r in whole:
        plates[(str(r.get("run_id", "")), r.get("plate"))].append(r)
    found = []
    for place, members in sorted(plates.items(), key=lambda item: (item[0][0], item[0][1] or "")):
        if samples and place != (run_id, plate):
            continue
        names = sorted(samples) if samples else _shared_names(members, place, is_control, metadata)
        options = {name: _options([r for r in members if r["sample"] == name], wells_per_culture) for name in names}
        common = shape or _best_shape([option for option in options.values() if option])
        for name, option in options.items():
            chosen = common if common in option else None if shape else _best_shape([option])
            # Another plate may hold the same cultures with other genes, so only names on this plate are taken.
            split = _split_one(place, name, option, chosen, {r["sample"] for r in members if r["sample"] != name}) if chosen else None
            found += [split] if split else []
    return found


def _changed(metadata: dict[str, Any], before: list[Record], after: list[Record], events: list[dict[str, Any]]) -> dict[str, Any]:
    return {**metadata, "sample_instances": carried_annotations(before, after, metadata), "qc_decisions": reopened_reviews(metadata.get("qc_decisions", {}), before, after),
            "context_revision": metadata.get("context_revision", 0) + 1,
            "audit_events": [*metadata.get("audit_events", []), *events]}


def apply_splits(records: list[Record], metadata: dict[str, Any], splits: list[dict[str, Any]], is_control: IsControl,
                 now: str) -> tuple[list[Record], dict[str, Any]]:
    """New records with the cultures named, and metadata that remembers the assumption. Raises ValueError if a name is taken."""
    updated = records
    for split in splits:
        updated, _ = apply_layout(updated, split["run_id"], split["plate"], split["wells"], is_control)
    replaced = {(*_place(s), s["sample"]) for s in splits}
    kept = [s for s in metadata.get("replicate_splits", []) if isinstance(s, dict) and (*_place(s), s["sample"]) not in replaced]
    events = [{"at": now, "action": "replicates_split", **{key: s[key] for key in _KEPT if key not in ("wells", "basis")}} for s in splits]
    return updated, {**_changed(metadata, records, updated, events),
                     "replicate_splits": [*kept, *({key: s[key] for key in _KEPT} | {"at": now} for s in splits)]}


def confirm_splits(records: list[Record], metadata: dict[str, Any], run_id: str, now: str) -> dict[str, Any]:
    """The scientist states that the cultures of this run are as the wells are named now."""
    current = _current(records)
    active = {(*_place(s), s["sample"]) for s in active_splits(records, metadata) if s["run_id"] == run_id}
    if not active:
        raise LookupError("This run has no split replicates to confirm.")

    def confirmed(split: dict[str, Any]) -> dict[str, Any]:
        return {**split, "confirmed_wells": {well: current.get((*_place(split), well), "") for well in split["wells"]}, "confirmed_at": now}
    return {**metadata,
            "replicate_splits": [confirmed(s) if (*_place(s), s["sample"]) in active else s for s in metadata["replicate_splits"]],
            "audit_events": [*metadata.get("audit_events", []), {"at": now, "action": "replicates_confirmed", "run_id": run_id, "samples": sorted(s for _, _, s in active)}]}


def undo_splits(records: list[Record], metadata: dict[str, Any], run_id: str, is_control: IsControl, now: str) -> tuple[list[Record], dict[str, Any]]:
    """Give the cultures of this run their shared name back. Wells the scientist gave another name keep it."""
    current = _current(records)
    active = {(*_place(s), s["sample"]) for s in active_splits(records, metadata) if s["run_id"] == run_id}
    if not active:
        raise LookupError("This run has no split replicates to undo.")
    stored = [s for s in metadata["replicate_splits"] if (*_place(s), s["sample"]) in active]
    updated = records
    for split in stored:
        updated, _ = apply_layout(updated, split["run_id"], split["plate"], {well: split["sample"] for well in _still_split(split, current)}, is_control)
    events = [{"at": now, "action": "replicates_unsplit", "run_id": run_id, "plate": s.get("plate"), "sample": s["sample"]} for s in stored]
    return updated, {**_changed(metadata, records, updated, events), "replicate_splits": [s for s in metadata["replicate_splits"] if s not in stored]}
