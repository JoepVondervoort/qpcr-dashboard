"""Welch's and the paired t-test on ΔCt, with one value per culture and never one per qPCR well.

What replicate 1 shares across conditions decides the test: nothing in particular (Welch), or the same day,
passage or donor (paired). A test that cannot be done always says why.
"""
from __future__ import annotations

import math
from collections import Counter
from statistics import mean
from typing import Any, Callable, NamedTuple

from scipy import stats

from .normality import normality

Found = dict[str, Any]
WELCH, PAIRED, NO_TEST = "welch", "paired", "descriptive"
METHODS = (NO_TEST, WELCH, PAIRED)
TESTS = {WELCH: "Welch’s t-test on ΔCt, two-sided", PAIRED: "Paired t-test on ΔCt, two-sided"}
# The two tests assume different things, so any other design gets fold changes only. Nobody asked yet: Welch, the default.
_METHOD_OF_DESIGN = {"unknown": WELCH, "independent": WELCH, "paired": PAIRED}
ONE_EXPERIMENT = "All cultures come from one experiment, so the p-value says how clear the difference is in this experiment, not whether it returns in a repeat."
FEW = "With fewer than three {what} it is exploratory."
# Differences below this are rounding, not variation between cultures.
_NO_VARIATION = 1e-9


class Culture(NamedTuple):
    name: str
    delta_ct: float
    replicate: str = ""
    # The passage, donor or day this culture came from, when the scientist filled it in.
    unit: str = ""


def method_for(design_type: str) -> str:
    return _METHOD_OF_DESIGN.get(design_type, NO_TEST)


def _listed(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def _unit_key(culture: Culture) -> str:
    """Units are typed by hand: "Donor A" and "donor a " are the same donor."""
    return culture.unit.strip().casefold()


def _not_tested(reason: str, **found: Any) -> Found:
    return {"status": "not_tested", "reason": reason, **found}


def _constant(values: list[float]) -> bool:
    return max(values) - min(values) <= _NO_VARIATION


def _tested(result: Any, difference: float, reason: str, **found: Any) -> Found:
    interval = result.confidence_interval(confidence_level=0.95)
    numbers = [float(x) for x in (result.statistic, result.pvalue, result.df, interval.low, interval.high)]
    if not all(map(math.isfinite, numbers)):
        return _not_tested("The t-test gives no usable number for these values.", **found)
    statistic, p_value, df, low, high = numbers
    return {"status": "tested", "reason": reason, "p_value": p_value, "statistic": statistic, "df": df, "delta_ct_difference": difference,
            "delta_ct_ci": [low, high], "ratio_of_geometric_means": 2 ** -difference, **found}


def welch_test(own: list[Culture], controls: list[Culture]) -> Found:
    if min(len(own), len(controls)) < 2:
        return _not_tested("At least two complete cultures per condition are required.")
    counts, written = Counter(_unit_key(c) for c in [*own, *controls]), {_unit_key(c): c.unit.strip() for c in [*controls, *own]}
    shared = sorted(written[unit] for unit, count in counts.items() if unit and count > 1)
    if shared:
        return _not_tested(f"Some cultures share biological unit{'' if len(shared) == 1 else 's'} {_listed(shared)}, so Welch’s test cannot count them separately. "
                           "If the conditions share a day, passage or donor, choose the paired test.")
    values, against = [c.delta_ct for c in own], [c.delta_ct for c in controls]
    if _constant(values) and _constant(against):
        return _not_tested("There is no variation between the cultures of either condition, so a t-test cannot be calculated.")
    few = [FEW.format(what="cultures per condition")] if min(len(own), len(controls)) < 3 else []
    return _tested(stats.ttest_ind(values, against, equal_var=False), mean(values) - mean(against), " ".join([ONE_EXPERIMENT, *few]))


def _pairing_key(cultures: list[Culture]) -> tuple[Callable[[Culture], str], str] | None:
    """What partners have in common: the biological unit when it is filled in, otherwise the replicate number."""
    filled = [bool(_unit_key(c)) for c in cultures]
    if any(filled):
        return (_unit_key, "biological unit") if all(filled) else None
    return lambda c: c.replicate.strip().casefold(), "replicate"


def _pairing_problem(own: list[Culture], controls: list[Culture], key: Callable[[Culture], str], what: str) -> str | None:
    nameless = [c.name for c in [*own, *controls] if not key(c)]
    if nameless:
        return f"The pairs are unclear: {_listed(nameless)} {'is' if len(nameless) == 1 else 'are'} without a replicate number. Fill it in under Check samples."
    for cultures in (own, controls):
        double = [c for c in cultures if sum(key(other) == key(c) for other in cultures) > 1]
        if double:
            label = double[0].unit.strip() if what == "biological unit" else double[0].replicate.strip()
            members = [c.name for c in double if key(c) == key(double[0])]
            return f"The pairs are unclear: one condition has {what} {label} more than once ({_listed(members)})."
    return None


def paired_test(own: list[Culture], controls: list[Culture]) -> Found:
    pairing = _pairing_key([*own, *controls])
    if pairing is None:
        return _not_tested("The pairs are unclear: some of these cultures have a biological unit and others do not. Fill it in for all of them, or for none.")
    key, what = pairing
    problem = _pairing_problem(own, controls, key, what)
    if problem:
        return _not_tested(problem)
    partners = {key(c): c for c in controls}
    pairs = [(c, partners[key(c)]) for c in own if key(c) in partners]
    matched = {c.name for pair in pairs for c in pair}
    unpaired = [c.name for c in [*own, *controls] if c.name not in matched]
    left_out = [f"{_listed(unpaired)} {'has' if len(unpaired) == 1 else 'have'} no partner with the same {what} and {'is' if len(unpaired) == 1 else 'are'} left out of this test."] if unpaired else []
    found = {"pairs": [[c.name, partner.name] for c, partner in pairs], "unpaired": unpaired}
    if len(pairs) < 2:
        return _not_tested(" ".join(["A paired test needs at least two pairs.", *left_out]), **found)
    differences = [c.delta_ct - partner.delta_ct for c, partner in pairs]
    if _constant(differences):
        return _not_tested("There is no variation between the pairs, so a t-test cannot be calculated.", **found)
    few = [FEW.format(what="pairs")] if len(pairs) < 3 else []
    reason = " ".join([f"Each culture is compared with the control culture of the same {what}.", *left_out, *few])
    return _tested(stats.ttest_rel([c.delta_ct for c, _ in pairs], [partner.delta_ct for _, partner in pairs]), mean(differences), reason,
                   **found, difference_normality=normality(differences))
