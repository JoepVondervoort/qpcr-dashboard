"""What was decided about samples, after those samples were renamed, moved or split again.

Controls and exclusions are saved by sample name, but a name can move to other wells. They are therefore carried over
by the wells they were chosen for. What cannot be carried over without guessing is left out, so that the scientist is
asked again; it is never applied to other wells silently.
"""
from __future__ import annotations

from collections import defaultdict
from typing import Any, Iterable, NamedTuple

from .layout import UNASSIGNED_SAMPLE
from .review import instances, sample_instance_id
from .sample_metadata import analysis_group, has_comma_time, infer_sample_metadata

Record = dict[str, Any]
Wells = dict[str, list[str]]
Controls = dict[str, list[str]]

# What the scientist says about a condition; a replicate number or biological unit belongs to one culture only.
_OF_THE_CONDITION = ("condition", "series", "timepoint", "time_unit", "concentration_nm", "cell_line", "confluency", "role")
_NAMES_A_CONDITION = ("condition", "series", "timepoint", "time_unit", "concentration_nm", "cell_line", "confluency")

# Audit events after which a sample name can stand for other wells. A layout event that only confirms names has 0 wells.
_NAMES_MOVED = frozenset({"plate_layout_updated", "replicates_split", "replicates_unsplit", "samples_numbered", "samples_unnumbered"})
# "?" and "!" separate this from every real "sheet!well" (frontend: carryOver.ts).
_UNKNOWN_WELLS = "?!"


class Before(NamedTuple):
    """The comparison as it was saved: the control of each condition, the condition and the wells of each sample."""
    controls: Controls
    groups: dict[str, str]
    wells: Wells


def sample_wells(records: Iterable[Record], run_id: str) -> Wells:
    """The wells of each named sample. The sheet keeps identifying a plate when other plates join its run."""
    found: dict[str, set[str]] = defaultdict(set)
    for r in records:
        if r.get("run_id") == run_id and r["sample"] != UNASSIGNED_SAMPLE:
            found[r["sample"]].add(f"{r.get('sheet', '')}!{r['well']}")
    return {sample: sorted(wells) for sample, wells in found.items()}


def wells_when_saved(result: Record, saved_at: str, events: Iterable[Record]) -> Wells:
    """The wells each sample had when this result was saved.

    Results of earlier versions did not record them. As long as no name moved since, names still say enough and nothing
    is returned. After that the wells are unknown: every sample gets a placeholder that no sample holds now, so that its
    choices are asked again instead of applied to whichever wells carry the name today.
    """
    if result.get("sample_wells"):
        return result["sample_wells"]
    moved = any(e.get("action") in _NAMES_MOVED and e.get("run_id") == result.get("run_id") and e.get("wells") != 0
                and str(e.get("at", "")) > saved_at for e in events)
    names = {*result.get("sample_groups", {}), *result.get("excluded_samples", []), *result.get("exclusion_reasons", {})}
    return {name: [f"{_UNKNOWN_WELLS}{name}"] for name in sorted(names)} if moved else {}


def follow_wells(sample: str, before: Wells, now: Wells) -> tuple[list[str], bool]:
    """The samples that hold this sample's wells now, and whether they hold no other wells of that time."""
    own = set(before.get(sample, []))
    if not own:
        return ([sample], True) if sample in now else ([], False)
    known = {well for wells in before.values() for well in wells}
    found = sorted(name for name, wells in now.items() if own & set(wells))
    return found, bool(found) and all(set(now[name]) & known <= own for name in found)


def _origins(sample: str, before: Before, now: Wells) -> list[str]:
    own = set(now.get(sample, []))
    return [old for old in before.groups if own & set(before.wells.get(old, []))] if before.wells else [s for s in [sample] if s in before.groups]


def _controls_now(chosen: list[str], before: Before, after: dict[str, str], now: Wells) -> list[str]:
    """The control samples as they are now; empty when that is unclear. A whole control condition stays whole."""
    labels = {before.groups[s] for s in chosen if s in before.groups}
    if {s for s, label in before.groups.items() if label in labels} != set(chosen):
        followed = [follow_wells(s, before.wells, now) for s in chosen] if before.wells else [([s], True) if s in after else ([], False) for s in chosen]
        names = sorted({name for found, _ in followed for name in found})
        return names if all(exact for _, exact in followed) and set(names) <= set(after) else []
    conditions = set()
    for label in labels:
        moved = {label} if label in after.values() else {after[s] for s in after if any(before.groups[old] == label for old in _origins(s, before, now))}
        if len(moved) != 1:
            return []
        conditions |= moved
    return sorted(s for s, label in after.items() if label in conditions)


def carried_controls(before: Before, after: dict[str, str], now: Wells) -> Controls:
    """The control of each condition in after (sample -> condition, without excluded samples).

    A condition that still exists keeps its own control. A new one takes over a control only when all its samples
    come from conditions that shared it.
    """
    members: dict[str, list[str]] = defaultdict(list)
    for sample, condition in after.items():
        members[condition].append(sample)
    found = {}
    for condition, samples in members.items():
        sources = {condition} if condition in before.controls else {before.groups[old] for s in samples for old in _origins(s, before, now)}
        if not sources or not sources <= set(before.controls):
            continue
        options = {tuple(_controls_now(before.controls[source], before, after, now)) for source in sources}
        if len(options) == 1 and (controls := list(options.pop())):
            found[condition] = controls
    return found


def carried_annotations(before: list[Record], after: list[Record], metadata: dict[str, Any]) -> dict[str, Any]:
    """The saved sample annotations once wells changed name: a new name takes the condition its wells had.

    Raises ValueError when wells with different conditions come together under one name.
    """
    saved, legacy = metadata.get("sample_instances", {}), metadata.get("sample_metadata", {})
    known = instances(before, legacy, saved)
    moved = {(r["run_id"], r.get("plate"), r["sample"]) for old, r in zip(before, after) if old["sample"] != r["sample"]}
    origins: dict[tuple[str, str], set[str]] = defaultdict(set)
    for old, r in zip(before, after):
        if (r["run_id"], r.get("plate"), r["sample"]) in moved:
            origins[(r["run_id"], r["sample"])].add(old["sample"])
    result = dict(saved)
    for (run, name), sources in origins.items():
        key = sample_instance_id(run, name)
        if not any(sample_instance_id(run, s) in saved or s in legacy for s in sources):
            # An annotation of an earlier sample with this name says nothing about these wells.
            result = result if key in known else {k: v for k, v in result.items() if k != key}
            continue
        contexts = [{field: known[sample_instance_id(run, s)].get(field) for field in _OF_THE_CONDITION} for s in sorted(sources)]
        if any(context != contexts[0] for context in contexts):
            raise ValueError(f"The wells that would become {name} have different conditions in Check samples ({', '.join(sorted(sources))}). "
                             "Give them the same condition first, or name the wells under Plate layout.")
        result = {**result, key: {**contexts[0], "replicate": infer_sample_metadata(name)["replicate"], "biological_unit_id": ""}}
    return result


def carried_exclusions(reasons: dict[str, str], before: Wells, now: Wells) -> tuple[dict[str, str], list[str]]:
    """The exclusion reasons under the names the excluded wells have now, and the samples for which that is unclear."""
    followed = {sample: follow_wells(sample, before, now) for sample in reasons}
    return ({name: reasons[sample] for sample, (names, exact) in followed.items() if exact for name in names},
            sorted(sample for sample, (_, exact) in followed.items() if not exact))


def _current_groups(settings: dict[str, Any], records: list[Record], annotations: dict[str, Any], edited: Iterable[str]) -> dict[str, str]:
    """The condition of each biological sample: as calculated before, unless its annotation changed since.

    Earlier versions left the cell line and confluency out of the name. Such a name is made again, so that a new
    calculation keeps cell lines apart. So is a name with a comma in its time, which they made in another way: cultures
    that were edited since would otherwise get another condition than the others.
    """
    saved, previous = settings.get("sample_groups", {}), settings.get("instance_metadata", {})
    groups = {}
    for r in records:
        key, name = r["sample_instance_id"], r["sample"]
        current = annotations[key]
        if current.get("role") == "technical_control":
            continue
        changed = any(previous[key].get(k) != current.get(k) for k in _NAMES_A_CONDITION) if key in previous else key in edited
        outdated = key in previous and saved.get(name) == analysis_group({**previous[key], "cell_line": None, "confluency": None})
        groups[name] = analysis_group(current) if changed or outdated or name not in saved or has_comma_time(current.get("condition") or "") else saved[name]
    return groups


def carried_settings(settings: dict[str, Any], before: Wells, records: list[Record], annotations: dict[str, Any], edited: Iterable[str]) -> dict[str, Any]:
    """Saved analysis settings for the samples of this run as they are now. Raises ValueError with what must be chosen again.

    before holds the wells each sample had when the settings were saved, or nothing for analyses that did not record them.
    """
    run = settings["run_id"]
    now, groups = sample_wells(records, run), _current_groups(settings, records, annotations, edited)
    reasons = {s: settings.get("exclusion_reasons", {}).get(s, "") for s in settings.get("excluded_samples", [])}
    exclusions, unclear = carried_exclusions(reasons, before, now)
    if unclear:
        raise ValueError(f"The wells of excluded sample(s) {', '.join(unclear[:3])}{' …' if len(unclear) > 3 else ''} now belong to samples that were not excluded, or have no name. "
                         "Choose the exclusions again in Choose comparisons, then calculate.")
    controls = settings.get("comparison_controls") or {}
    if controls:
        kept = {s: g for s, g in settings.get("sample_groups", {}).items() if s not in reasons}
        controls = carried_controls(Before(controls, kept, before), {s: g for s, g in groups.items() if s not in exclusions}, now)
        if not controls:
            raise ValueError("The conditions changed, so it is no longer clear what each one is compared with. "
                             "Choose the controls again in Choose comparisons, then calculate.")
        baselines = sorted({s for chosen in controls.values() for s in chosen})
    else:
        baselines = settings.get("baseline_samples") or [s for s in [settings.get("baseline_sample")] if s]
        moved = [s for s in baselines if follow_wells(s, before, now) != ([s], True)]
        if moved:
            raise ValueError(f"Control sample(s) {', '.join(moved[:3])}{' …' if len(moved) > 3 else ''} were renamed in the plate layout or have other wells now. "
                             "Choose the controls again in Choose comparisons, then calculate.")
    return {**settings, "sample_groups": groups, "excluded_samples": sorted(exclusions), "exclusion_reasons": exclusions,
            "comparison_controls": controls, "baseline_samples": baselines, "instance_metadata": annotations, "sample_metadata": {}}
