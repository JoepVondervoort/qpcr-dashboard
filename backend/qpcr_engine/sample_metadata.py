"""Sample-name suggestions describe conditions and time, never statistical pairing."""
import re
from collections.abc import Iterable
from typing import Any, NamedTuple
from .comma_numbers import comma_readings
from .contexts import with_context
from .concentrations import has_concentration, infer_concentration, split_added_dose, unclear_concentration, with_concentration

# Numbers joined by commas are taken together; what the comma means is decided in comma_numbers.
_LIST = r'\d+(?:\.\d+)?(?:,\d+(?:\.\d+)?)*'
_NUMBER = rf'(-?{_LIST})'
_FLAGS = re.I | re.ASCII
# A word unit, then a number: "day 0", "Day21", "_day0", "dpt3". A letter or digit right before
# the unit makes it part of another word, so it never starts a time point.
_WORD_FIRST = re.compile(rf'(?<![a-z0-9])(days?|dpt|hours?|hrs?)\s*{_NUMBER}(?![a-z0-9])', _FLAGS)
# A number, then a unit: "72h", "48 hpt", "7 days". A bare "d" is left out: "3D" is usually a culture format.
_NUMBER_FIRST = re.compile(rf'(?<!\d,)(?:(?<![a-z0-9.])|(?<=[a-z.])(?=\d+(?:\.\d+)?,\d))({_LIST})\s*(hours?|hrs?|hpt|h|days?|dpt)(?![a-z0-9])', _FLAGS)
# "d7" is common for day 7, but a single letter is a guess. A single "h" before a number is never
# read as hours: H1, H9 and NCI-H1299 are cell lines.
_LETTER_FIRST = re.compile(rf'(?<![a-z0-9])(d)\s*{_NUMBER}(?![a-z0-9])', _FLAGS)
# "day 0,5 nM": the number behind the comma has a unit of its own, so the day is 0.
_OTHER_QUANTITY = re.compile(r'(?:,\d|\s*(?:[pnuµμm]?M|[npuµμm]?g|[nuµμm]?l|mins?|h|hrs?|hours?|hpt|days?|dpt|%|x)(?![a-z0-9]))', _FLAGS)
# In the lab's naming convention, the final .N denotes a biological replicate.
_REPLICATE = re.compile(r'\.(\d+)$', re.ASCII)
# "day 21.2 RS": a label after the replicate number of a time point belongs to the condition.
_REPLICATE_THEN_LABEL = re.compile(r'^(.*?(?<![a-z0-9])(?:days?|dpt|d|hours?|hrs?)\s*\d+(?:,\d+)*)\.(\d+)\s+([^\s.][^.]*)$', _FLAGS)
_SEPARATORS = ' _-'
# "LNP4_50_1", "Apt 44 1-2", "IMR90 2": a short trailing number may count replicates, or be a dose or a sample
# number. It is only ever asked about (see suffix_replicates), never applied without the scientist's answer.
_SUFFIX = re.compile(r'^(.*\S)([_\- ])(\d{1,2})$', re.ASCII)
MAX_SUFFIX_REPLICATES = 6
# A stem ending in a time, sequence or date word numbers time points, plates or runs, not replicates:
# "Week 2", "30 min 1", "T 3", "Plate 2", "Exp 2024-11-05".
_SEQUENCE_STEM = re.compile(r'(?:(?<![a-z0-9])(?:weeks?|wks?|w|mins?|minutes?|secs?|hours?|hrs?|h|days?|d|t|tp|time\s*points?|'
                            r'passages?|p|plates?|runs?|batch(?:es)?|lots?|exp(?:eriment)?s?|rounds?|cycles?)|\d{4}[-_]\d{1,2})$', re.I | re.ASCII)


class TimeReading(NamedTuple):
    value: float
    start: int
    end: int


class TimeToken(NamedTuple):
    """A time point in a name. Without a value its comma can mean several things, which are its readings."""
    value: float | None
    unit: str
    start: int
    end: int
    guessed: bool
    readings: tuple[TimeReading, ...] = ()
    # What versions before 0.2.5 read when the number holds a comma: the 5 of "1,5 h", the 1 of "day 1,5".
    alone: TimeReading | None = None


def find_time(text: str) -> TimeToken | None:
    """Word units first ("day"), then number-first forms ("72h"), then a single "d"."""
    for pattern, number_first in ((_WORD_FIRST, False), (_NUMBER_FIRST, True), (_LETTER_FIRST, False)):
        match = pattern.search(text)
        if match:
            break
    else:
        return None
    number, unit = (1, match[2]) if number_first else (2, match[1])
    unit = 'hour' if unit.lower().startswith('h') else 'day'
    # Underscores glued to the token ("_day0", "day28_resplit") are a lab habit, not a standard spelling.
    glued = (match.start() > 0 and text[match.start() - 1] == '_') or (match.end() < len(text) and text[match.end()] == '_')
    guessed = pattern is _LETTER_FIRST or (glued and not number_first)
    first, comma, _ = match[number].partition(',')
    if not number_first and (comma or text[match.end():match.end() + 1] == ',') and _OTHER_QUANTITY.match(text, match.end()):
        return TimeToken(float(first), unit, match.start(), match.start(number) + len(first), True)
    if not comma:
        return TimeToken(float(match[number]), unit, match.start(), match.end(), guessed)
    return _comma_time(text, match, number, unit, guessed)


def _comma_time(text: str, match: re.Match[str], number: int, unit: str, guessed: bool) -> TimeToken:
    written, start, first = match[number], match.start(number), number == 2
    negative = written.startswith('-')
    found = comma_readings(written.lstrip('-'), text[:start], first)

    def signed(value: float) -> float:
        return -value if negative and value else value

    alone = TimeReading(signed(found.alone), match.start() if first else start + written.rindex(',') + 1, start + written.index(',') if first else match.end())
    options = [signed(value) for value in found.options]
    readings = [alone if value == alone.value and found.clear is None else TimeReading(value, match.start(), match.end()) for value in options]
    return TimeToken(None if found.clear is None else signed(found.clear), unit, match.start(), match.end(), guessed, tuple(readings), alone)


def time_at(text: str, timepoint: float | None, unit: str) -> TimeToken | None:
    """The part of a name that says this time. In "1,5 h" that is all of it for 1.5 hours, and "5 h" for 5 hours.

    None when a time with a comma says something else: the name then stays as typed, so that two conditions keep two names.
    """
    token = find_time(text)
    if token is None or token.alone is None:
        return token
    said = next((r for r in (*token.readings, token.alone) if r.value == timepoint), None) if unit == token.unit else None
    return token._replace(value=said.value, start=said.start, end=said.end) if said else None


def time_label(unit: str, value: float) -> str:
    return f"{'Hour' if unit == 'hour' else 'Day'} {value:g}"


def has_comma_time(text: str) -> bool:
    token = find_time(text)
    return token is not None and token.alone is not None


def series_at(metadata: dict[str, Any]) -> str:
    """The series without a time that holds a comma, for the time point as it is now. A label of the scientist's own stays.

    The answer to an unclear time, or an earlier version, can have left another part of the name in the series ("drug 0," of "drug 0,5 h").
    """
    condition, series = metadata.get('condition') or '', metadata.get('series') or ''
    at = (metadata.get('timepoint'), metadata.get('time_unit') or 'day')
    name, added = split_added_dose(condition)

    def without(text: str, part: TimeToken | TimeReading | None) -> str:
        return (without_time(text, part) if part else '') or text

    token = find_time(name)
    if token and token.alone and series in {condition, *(without(name, part) + added for part in (*token.readings, token.alone))}:
        return without(name, time_at(name, *at)) + added
    return without(series, time_at(series, *at)) if has_comma_time(series) else series


def misread_times(text: str, timepoint: float | None, unit: str) -> dict[str, str]:
    """The time in a name when versions before 0.2.5 read it as this time because of its comma ("0,5 h" as 5 hours), with what else it can mean."""
    token = find_time(text)
    if token is None or token.alone is None or unit != token.unit or token.alone.value != timepoint or token.value == timepoint:
        return {}
    others = ' or '.join(time_label(unit, r.value) for r in token.readings if r.value != timepoint)
    written = text[token.start:token.end]
    return {written: f"“{written}” is saved as {time_label(unit, token.alone.value)}{f', but can mean {others}' if others else ''}. Check the time point."}


def without_time(text: str, token: TimeToken | TimeReading) -> str:
    """Remove the time token and join what remains with the separator that surrounded it."""
    left, right = text[:token.start], text[token.end:]
    left_core, right_core = left.rstrip(_SEPARATORS), right.lstrip(_SEPARATORS)
    gap = left[len(left_core):] or right[:len(right) - len(right_core)]
    separator = gap.strip(' ')[:1] or ' '
    return f"{left_core}{separator}{right_core}" if left_core and right_core else left_core or right_core


def _split_replicate(name: str) -> tuple[str, str, str]:
    """The condition, the replicate number, and a label that stood after that number."""
    text = name.strip()
    if replicate := _REPLICATE.search(text):
        return text[:replicate.start()].strip(), replicate[1], ''
    if labelled := _REPLICATE_THEN_LABEL.match(text):
        label = labelled[3].strip()
        return f"{labelled[1]} {label}", labelled[2], label
    return text, '', ''


def condition_of(name: str) -> str:
    return _split_replicate(name)[0]


def _time_checks(condition: str, time: TimeToken | None) -> list[str]:
    if time is None:
        return []
    written = condition[time.start:time.end]
    if time.value is None:
        named = f" ({' or '.join(time_label(time.unit, r.value) for r in time.readings)})" if len(time.readings) > 1 else ''
        return [f"“{written}” can be read in more than one way{named}; enter the time point"]
    return [f"the time point was read from “{written}”"] if time.guessed else []


def infer_sample_metadata(name: str) -> dict[str, Any]:
    condition, replicate, label = _split_replicate(name)
    time = find_time(condition)
    checks = [*([f"“{label}” after the replicate number was read as part of the condition"] if label else []), *_time_checks(condition, time)]
    known = time is not None and time.value is not None
    result: dict[str, Any] = {'condition': condition, 'series': (without_time(condition, time) if known else '') or condition, 'timepoint': time.value if known else None,
                              'time_unit': time.unit if time else 'day', 'replicate': replicate}
    dose = infer_concentration(condition)
    if dose is not None:
        result['concentration_nm'] = dose
    elif unclear := unclear_concentration(condition):
        checks.append(f'{unclear}; enter the concentration in nM')
    elif has_concentration(condition):
        checks.append('the molar concentration is ambiguous or invalid; enter the correct concentration in nM in Samples & design')
    if checks:
        summary = '; '.join(checks)
        result['name_check'] = f"{summary[0].upper()}{summary[1:]}. Check this suggestion."
    return result


def suffix_replicates(names: Iterable[str]) -> dict[str, tuple[str, str, str]]:
    """Names whose trailing number may be a replicate number: name -> (stem, separator, number).

    A name qualifies only with siblings that share its stem and whose numbers form a short consecutive run,
    such as "_1, _2" or "_3, _4". Doses ("_50, _100"), sample numbers 1-12 and time points ("day 2") do not.
    """
    groups: dict[str, dict[str, tuple[str, str]]] = {}
    for name in {str(value).strip() for value in names}:
        match = _SUFFIX.match(name)
        if not match or _REPLICATE.search(name) or _REPLICATE_THEN_LABEL.match(name):
            continue
        time = find_time(name)
        stem, separator, number = match.groups()
        if (time and time.end == len(name)) or _SEQUENCE_STEM.search(stem):
            continue
        groups[stem] = {**groups.get(stem, {}), name: (separator, number)}
    found: dict[str, tuple[str, str, str]] = {}
    for stem, members in groups.items():
        numbers = sorted(int(number) for _, number in members.values())
        consecutive = len(set(numbers)) == len(numbers) and numbers[-1] - numbers[0] + 1 == len(numbers)
        if 2 <= len(numbers) <= MAX_SUFFIX_REPLICATES and consecutive:
            found.update({name: (stem, separator, number) for name, (separator, number) in members.items()})
    return found


def analysis_group(metadata: dict[str, Any]) -> str:
    """The condition a culture belongs to: every row of Check samples has its own."""
    condition = with_concentration(metadata['condition'].strip(), metadata.get('concentration_nm'))
    if metadata.get('timepoint') is None:
        return with_context(condition, metadata)
    # The time leaves the name before the cell line joins it: "D283" is a cell line, not day 283.
    unit = metadata.get('time_unit') or 'day'
    time = time_at(condition, metadata['timepoint'], unit)
    base = with_context((without_time(condition, time) if time else condition).strip(' _-·'), metadata)
    return f"{base or metadata['series']} · {time_label(unit, metadata['timepoint'])}"
