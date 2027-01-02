"""Which biological samples define 1× when a target is not detected in the chosen baseline."""
from __future__ import annotations

from collections import defaultdict
from typing import Any, NamedTuple

from .sample_metadata import find_time, without_time


class Baseline(NamedTuple):
    samples: list[str]
    note: str | None
    # Samples measured before a later baseline; they get no fold change.
    before: frozenset[str]


def time_label(unit: str, value: float) -> str:
    return f"{'Hour' if unit == 'hour' else 'Day'} {value:g}"


def course_of(metadata: dict[str, Any]) -> str:
    """The time course a sample belongs to; names that are only a time point ("Day 7.1") share one."""
    series = str(metadata.get("series") or "")
    token = find_time(series)
    return "" if token and not without_time(series, token).strip(" _-·") else series


def _excluded_note(target: str, out: dict[str, list[str]], kept: int) -> str:
    """Which control cultures no longer count, and through which gene. A reference gene takes its culture out for every target."""
    names: dict[str, list[str]] = defaultdict(list)
    for sample, assays in out.items():
        names[next((assay for assay in assays if assay != target), target)].append(sample)
    wells = " and ".join(f"the {assay} wells of {', '.join(found)}" for assay, found in names.items())
    scope = f"For {target} the" if target in names else "The"
    return f"{scope} control uses {kept} of its {kept + len(out)} cultures: {wells} were excluded."


def resolve_baseline(target: str, baselines: list[str], steps: dict[str, dict[str, Any]], samples: list[str],
                     metadata: dict[str, dict[str, Any]] | None, excluded: dict[str, list[str]] | None = None) -> Baseline:
    """The chosen baseline without the cultures whose wells the scientist excluded, or a later time point (see _detected_baseline).

    excluded: sample -> the required genes of which the scientist excluded every well. Such a culture has no delta Ct by
    choice, not by accident, so the other control cultures define 1x. A lost reference gene is judged first: it takes its
    culture out for every target, so only the remaining cultures say whether the target itself can still be used.
    """
    out = {s: assays for s in baselines if (assays := (excluded or {}).get(s))}
    with_reference = [s for s in baselines if all(assay == target for assay in out.get(s, []))]
    if out and not with_reference:
        raise ValueError(f"The wells of a reference gene were excluded in every control sample ({', '.join(baselines)}). Include the wells "
                         "of at least one again, or choose another control or reference gene.")
    kept = [s for s in with_reference if s not in out]
    used = kept or with_reference
    baseline = _detected_baseline(target, used, steps, samples, metadata, target_excluded=not kept)
    left_out = {s: assays for s, assays in out.items() if s not in used}
    # A later baseline replaces the control altogether: how many of its cultures are left then says nothing.
    if not left_out or baseline.samples != used:
        return baseline
    return baseline._replace(note=_excluded_note(target, left_out, len(used)))


def _detected_baseline(target: str, baselines: list[str], steps: dict[str, dict[str, Any]], samples: list[str],
                       metadata: dict[str, dict[str, Any]] | None, target_excluded: bool = False) -> Baseline:
    """Keep the baseline, or move to the first later time point where every sample has the target.

    target_excluded: the scientist excluded the target in all of these; it may well have been detected there.
    """
    missing = [s for s in baselines if steps[s]["delta_ct"] is None]
    if not missing:
        return Baseline(baselines, None, frozenset())
    no_reference = [s for s in missing if steps[s]["reference_ct_mean"] is None]
    if no_reference:
        absent = sorted({assay for s in no_reference for assay, value in steps[s]["reference_ct_means"].items() if value is None})
        raise ValueError(f"Control sample(s) {', '.join(no_reference)} have no usable Ct for reference gene(s) {', '.join(absent)}.")
    lead = f"{target} {'has no usable Ct' if target_excluded else 'was not detected'} in control sample(s) {', '.join(missing)}"
    # A minority of failed replicates is a technical problem; moving the baseline would hide valid samples.
    if (len(baselines) - len(missing)) * 2 > len(baselines):
        raise ValueError(f"{lead}, although the other control samples have it. Exclude the wells without a Ct, or the whole sample, under Set up analysis, or choose other controls.")
    times = [(metadata or {}).get(s) or {} for s in baselines]
    if any(t.get("timepoint") is None for t in times):
        raise ValueError(f"{lead}. Record time points in Samples & design to normalize to the first time point where it is measurable.")
    units = {t.get("time_unit", "day") for t in times}
    if len(units) > 1:
        raise ValueError(f"{lead}, and the control samples mix hours and days.")
    unit, courses, start = units.pop(), {course_of(t) for t in times}, max(t["timepoint"] for t in times)

    def time_of(sample: str, any_course: bool = False) -> float | None:
        m = (metadata or {}).get(sample) or {}
        same_course = any_course or course_of(m) in courses
        return m.get("timepoint") if same_course and m.get("time_unit", "day") == unit else None

    later: dict[float, list[str]] = defaultdict(list)
    for sample in samples:
        point = time_of(sample)
        if point is not None and point > start:
            later[point].append(sample)
    for point in sorted(later):
        if all(steps[s]["delta_ct"] is not None for s in later[point]):
            # Every series loses its earlier time points, so nothing is shown relative to a later baseline.
            before = frozenset(s for s in samples if (t := time_of(s, any_course=True)) is not None and t < point)
            why = (f"has no control culture left at {time_label(unit, start)}, because wells were excluded" if target_excluded
                   else f"was not detected in every control sample ({time_label(unit, start)})")
            note = (f"{target} {why}. Fold changes are relative to "
                    f"{time_label(unit, point)}, the first time point where it was detected in every sample; earlier time points are not shown.")
            return Baseline(sorted(later[point]), note, before)
    raise ValueError(f"{lead}, and no later time point has it detected in every sample.")
