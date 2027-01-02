"""Reading a CSV file as rows, whatever language settings Excel wrote it with."""
from __future__ import annotations

import codecs
import csv
import io
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any, NamedTuple

Row = tuple[Any, ...]
# With a decimal comma Excel puts semicolons between the columns; text copied from a sheet has tabs.
DELIMITERS = (",", ";", "\t")
# How Excel saves "CSV" on Windows when UTF-8 is not chosen. The file itself does not say so.
_WINDOWS = "cp1252"
_DIGITS = re.compile(r"\s*\d+\s*")
_DECIMAL = re.compile(r"\s*\d+[.,]\d+\s*")


class CsvText(NamedTuple):
    text: str
    # False when the letters beyond plain English were read with Windows settings, which is an assumption.
    certain: bool


def read_csv_text(path: Path) -> CsvText:
    content = path.read_bytes()
    try:
        return CsvText(content.decode("utf-16" if content.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)) else "utf-8-sig"), True)
    except UnicodeDecodeError:
        pass  # Not Unicode: an older encoding.
    try:
        return CsvText(content.decode(_WINDOWS), False)
    except UnicodeDecodeError as error:
        raise ValueError("This file could not be read as text. Export the results again, or save them as .xlsx.") from error


def csv_readings(text: str) -> Iterator[list[Row]]:
    """The rows for each possible separator, the most common first. The caller knows which one makes sense."""
    for delimiter in DELIMITERS:
        yield [tuple(cell if cell.strip() else None for cell in row) for row in csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)]


def check_whole_numbers(rows: list[Row], header: int, ct_column: int) -> None:
    """Refuse a table in which 28,53 fell apart into 28 and 53: such a row is longer than its header, and no Ct has decimals."""
    split = False
    for row in rows[header + 1:]:
        if all(cell is None for cell in row):
            break  # The table ends here.
        ct, following = (row[column] or "" if column < len(row) else "" for column in (ct_column, ct_column + 1))
        if _DECIMAL.fullmatch(ct):
            return
        split = split or len(row) > len(rows[header]) and bool(_DIGITS.fullmatch(ct) and _DIGITS.fullmatch(following))
    if split:
        raise ValueError("This file has a comma both between the columns and inside the Ct values (such as 28,53), so they cannot be told apart. "
                         "Save it as .xlsx, or export it again with a decimal point.")
