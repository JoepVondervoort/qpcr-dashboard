"""What numbers joined by commas in a sample name mean: "0,5" is 0.5, but "2,50" can be 2.5, or number 2 beside 50."""
from __future__ import annotations

import re
from typing import NamedTuple

# "0,5" has one meaning. "0,50" has two: nobody needs that last zero, so it can be number 0 beside 50.
_BELOW_ONE = re.compile(r"-?0,\d*[1-9](?:e[+-]?\d+)?", re.I)
_DECIMAL = re.compile(r"\d+,\d+(?:e[+-]?\d+)?", re.I)
_THOUSANDS = re.compile(r"\d{1,3}(?:,\d{3})+(?:\.\d+)?")
# A number right behind a letter, a point, a # or one of these words counts something: "LNP0,5 nM", "day 0,5 nM".
_BEFORE_A_COUNT = re.compile(r"(?:[a-z.#]|(?<![a-z0-9])(?:days?|dag(?:en)?|div|dpt|hpt|dpi|hpi|hours?|hrs?|uur|uren|weeks?|wks?|weken|months?|maand(?:en)?|mins?|minutes?|minuten|secs?|seconds?|time|time\s*points?|tp|[dhtwpn]|no|nr|number|rep(?:licate)?s?|passages?|plates?|wells?|runs?|batch(?:es)?|lots?|exp(?:eriment)?s?|rounds?|cycles?|stages?|samples?|cultures?|clones?|donors?|groups?|guides?)[\s_:=.#+/-]*)$", re.I)


class Readings(NamedTuple):
    """`clear`: the only thing it can mean, or None when it can be one of `options`. `alone`: the one number that earlier versions read."""
    clear: float | None
    options: tuple[float, ...]
    alone: float


def comma_readings(number: str, before: str, first: bool = False) -> Readings:
    """number: "2,50". before: the name up to it. first: the number before the comma can stand alone ("day 2,50"), else the one behind it ("2,50 nM")."""
    part, decimal = (number.partition(",")[0] if first else number.rpartition(",")[2]), number.replace(",", ".")
    alone = float(part)
    if _BELOW_ONE.fullmatch(number) and not _BEFORE_A_COUNT.search(before):
        return Readings(float(decimal), (float(decimal),), alone)
    whole = [*([float(decimal)] if _DECIMAL.fullmatch(number) else []), *([float(number.replace(",", ""))] if _THOUSANDS.fullmatch(number) else [])]
    # Nobody writes 0 as "00": "5,00 nM" has one meaning, "5,0 nM" can also be number 5 without the drug.
    options = tuple(dict.fromkeys([*whole, *([alone] if first or alone > 0 or part == "0" else [])]))
    return Readings(options[0] if whole and len(options) == 1 else None, options, alone)
