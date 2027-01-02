"""Which control samples define 1× for each sample.

The scientist may choose a control per condition (comparison_controls); a control at another dose is allowed and
reported. Without that choice, samples are matched to controls at the same concentration, or share one baseline.
"""
from __future__ import annotations

from typing import Any, Hashable, NamedTuple

from .baseline import Baseline, resolve_baseline
from .contexts import check_shared_controls, comparison_warnings, pooling_warning
from .concentrations import baseline_partitions, concentration_label, concentration_of

Metadata = dict[str, dict[str, Any]]


class Comparisons(NamedTuple):
    mode: str  # "shared", "concentration" or "condition"
    concentrations: dict[str, float | None]
    key_of: dict[str, Hashable]
    controls: dict[Hashable, list[str]]
    labels: dict[Hashable, str]
    warnings: list[str]


class Resolved(NamedTuple):
    baselines: dict[Hashable, Baseline]
    # Controls that cannot define 1× for this target, with the reason; their conditions get no fold change.
    problems: dict[Hashable, str]


def all_controls(comparison_controls: dict[str, list[str]]) -> list[str]:
    return list(dict.fromkeys(sample for samples in comparison_controls.values() for sample in samples))


def _doses(samples: list[str], concentrations: dict[str, float | None]) -> set[float]:
    return {dose for s in samples if (dose := concentrations[s]) is not None}


def _dose_text(doses: set[float]) -> str:
    return ", ".join(concentration_label(dose) for dose in sorted(doses))


def _context_warnings(condition: str, own: list[str], control: str, controls: list[str], metadata: Metadata) -> list[str]:
    mixed = pooling_warning(condition, own, metadata)
    return [*([mixed] if mixed else []), *comparison_warnings(condition, own, control, controls, metadata)]


def _shared_warnings(samples: list[str], groups: dict[str, str], key_of: dict[str, Hashable], controls: dict[Hashable, list[str]], metadata: Metadata) -> list[str]:
    members: dict[tuple[str, Hashable], list[str]] = {}
    for s in samples:
        if label := groups.get(s, "").strip():
            members.setdefault((label, key_of[s]), []).append(s)
    return list(dict.fromkeys(warning for (label, key), own in members.items()
                              for warning in _context_warnings(label, own, " + ".join(dict.fromkeys(groups.get(c, "").strip() or c for c in controls[key])), controls[key], metadata)))


def _per_condition(samples: list[str], groups: dict[str, str], chosen: dict[str, list[str]], metadata: Metadata | None) -> Comparisons:
    concentrations = {s: concentration_of(s, (metadata or {}).get(s)) for s in samples}
    ungrouped = [s for s in samples if not groups.get(s, "").strip()]
    if ungrouped:
        raise ValueError(f"Give {', '.join(ungrouped)} a condition in Check samples, or exclude them.")
    members: dict[str, list[str]] = {}
    for s in samples:
        members.setdefault(groups[s], []).append(s)
    unknown = sorted({s for condition in members for s in chosen.get(condition, [])} - set(samples))
    if unknown:
        raise ValueError(f"Control sample(s) {', '.join(unknown)} are excluded or not part of this run. Choose another control.")
    warnings = []
    for condition, own in members.items():
        controls = chosen.get(condition, [])
        if not controls:
            raise ValueError(f"Choose what {condition} is compared with, or exclude it.")
        control_names = " + ".join(dict.fromkeys(groups[s] for s in controls))
        warnings += _context_warnings(condition, own, control_names, controls, metadata or {})
        doses, control_doses = _doses(own, concentrations), _doses(controls, concentrations)
        if doses and control_doses and doses != control_doses:
            warnings.append(f"{condition} ({_dose_text(doses)}) is compared with {control_names} ({_dose_text(control_doses)}), a different concentration.")
        parts = {groups[s]: sum(groups[c] == groups[s] for c in controls) for s in controls}
        warnings += [f"Control {label} uses {count} of its {len(members[label])} cultures." if label == condition
                     else f"{condition} is compared with {count} of the {len(members[label])} cultures of {label}."
                     for label, count in parts.items() if count < len(members[label])]
    used = {s for condition in members for s in chosen[condition]}
    for s in sorted(used):
        if s not in chosen[groups[s]]:
            raise ValueError(f"{groups[s]} is itself a control, so it defines 1× and cannot be compared with another condition.")
    key_of: dict[str, Hashable] = {s: tuple(chosen[groups[s]]) for s in samples}
    controls = {key: list(key) for key in dict.fromkeys(key_of.values())}  # type: ignore[call-overload]
    labels = {key: " + ".join(dict.fromkeys(groups[s] for s in found)) for key, found in controls.items()}
    return Comparisons("condition", concentrations, key_of, controls, labels, warnings)


def plan_comparisons(samples: list[str], baselines: list[str], groups: dict[str, str], chosen: dict[str, list[str]] | None,
                     metadata: Metadata | None) -> Comparisons:
    if chosen:
        return _per_condition(samples, groups, chosen, metadata)
    check_shared_controls(baselines, metadata or {})
    concentrations, partitions = baseline_partitions(samples, baselines, metadata)
    matched = next(iter(partitions)) is not None
    key_of: dict[str, Hashable] = {s: concentrations[s] if matched else None for s in samples}
    return Comparisons("concentration" if matched else "shared", concentrations, key_of, dict(partitions),
                       {key: concentration_label(key) if key is not None else "" for key in partitions},
                       _shared_warnings(samples, groups, key_of, dict(partitions), metadata or {}))


def resolve_all(plan: Comparisons, target: str, steps: dict[str, dict[str, Any]], samples: list[str], metadata: Metadata | None,
                excluded: dict[str, list[str]] | None = None) -> Resolved:
    """The usable baseline per comparison. One failed control stops the target only when no other control works.

    excluded: sample -> the required genes of which the scientist excluded every well.
    """
    baselines: dict[Hashable, Baseline] = {}
    problems: dict[Hashable, str] = {}
    for key, controls in plan.controls.items():
        try:
            baselines[key] = resolve_baseline(target, controls, steps, [s for s in samples if plan.key_of[s] == key], metadata, excluded)
        except ValueError as error:
            if plan.mode != "condition":
                raise
            problems[key] = str(error)
    if not baselines:
        raise ValueError(" ".join(dict.fromkeys(problems.values())))
    return Resolved(baselines, problems)


def comparison_notes(plan: Comparisons, resolved: Resolved) -> list[str]:
    several = len(plan.controls) > 1
    notes = [f"{plan.labels[key]}: {b.note}" if several and plan.labels[key] else b.note for key, b in resolved.baselines.items() if b.note]
    if plan.mode == "concentration":
        return ["Each sample is compared with controls at the same concentration; doses are not pooled.", *plan.warnings, *notes]
    if plan.mode == "condition":
        return [*plan.warnings, *notes, *(f"No fold change versus {plan.labels[key]}: {reason}" for key, reason in resolved.problems.items())]
    return [*plan.warnings, *notes]


FAMILIES = {"condition": "versus each condition's own control samples", "concentration": "versus control samples at the same concentration",
            "shared": "versus the selected control samples"}
