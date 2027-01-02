"""Files written with European settings: a decimal comma, semicolons between the columns, and Excel's older text encoding."""
import io

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook

from backend import app as app_module
from backend.qpcr_engine.cells import ct_status, number
from backend.qpcr_engine.parser import import_qpcr_file

HEADER = ["Well", "Sample Name", "Target Name", "CT"]
CTS = {("ctrl.1", "T"): 28.53, ("ctrl.2", "T"): 28.5, ("drug.1", "T"): 25.25, ("drug.2", "T"): None,
       ("ctrl.1", "REF"): 18.07, ("ctrl.2", "REF"): 18.0, ("drug.1", "REF"): 18.4, ("drug.2", "REF"): 18.33}


def rows(comma: bool) -> list[list[str]]:
    shown = {key: "Undetermined" if ct is None else str(ct).replace(".", "," if comma else ".") for key, ct in CTS.items()}
    return [HEADER, *([f"A{index}", sample, gene, shown[sample, gene]] for index, (sample, gene) in enumerate(CTS, start=1))]


def csv_bytes(table: list[list[str]], delimiter: str = ";", encoding: str = "utf-8", before: str = "") -> bytes:
    return (before + "\r\n".join(delimiter.join(row) for row in table) + "\r\n").encode(encoding)


def xlsx_bytes(table: list[list[str]]) -> bytes:
    book, stream = Workbook(), io.BytesIO()
    for row in table:
        book.active.append(row)
    book.save(stream)
    return stream.getvalue()


def read(tmp_path, content: bytes, name: str = "plate.csv") -> dict:
    path = tmp_path / name
    path.write_bytes(content)
    return import_qpcr_file(str(path))


def cts(parsed: dict) -> dict[tuple[str, str], float | None]:
    return {(r["sample"], r["assay"]): r["ct"] for r in parsed["records"]}


@pytest.mark.parametrize("written, value", [
    ("28,53", 28.53), ("28.53", 28.53), ("28,5", 28.5), ("20,0", 20), (" 28,530 ", 28.53), ("28", 28), (28.53, 28.53), (28, 28), ("-1,5", -1.5),
    # With both signs the last one is the decimal sign.
    ("1,234.5", 1234.5), ("1.234,5", 1234.5),
])
def test_a_comma_is_read_as_a_decimal_sign(written, value):
    assert number(written) == pytest.approx(value)


@pytest.mark.parametrize("written", ["1,234,567", "28,,5", ",", "28,5,3", "28.53,", "28.5,3", "27.1,28", "28,5.3", "12,34.5", ",5", "28,", "28,5 3", "abc", "NaN", "inf"])
def test_what_is_not_one_number_is_never_guessed(written):
    assert number(written) is None


def test_a_ct_that_cannot_be_read_is_not_called_undetermined():
    assert ct_status("28,5,3") == (None, "invalid")
    assert ct_status("Undetermined") == (None, "undetermined")


def test_a_ct_that_is_not_one_number_is_named_on_import(tmp_path):
    table = [HEADER, ["A1", "c", "T", "28.5,3"], ["A2", "c", "T", "Undetermined"], ["A3", "c", "T", "28,5"], ["A4", "c", "T", "No Ct"]]
    for name, content in (("plate.csv", csv_bytes(table)), ("plate.xlsx", xlsx_bytes(table))):
        parsed = read(tmp_path, content, name)
        assert [r["ct"] for r in parsed["records"]] == [None, None, 28.5, None]
        assert "These Ct values could not be read as a number and count as no Ct: A1 “28.5,3”." in parsed["warnings"]


@pytest.mark.parametrize("delimiter, comma", [(",", False), (";", False), (";", True), ("\t", False), ("\t", True)])
def test_every_way_excel_writes_a_csv_gives_the_same_measurements(tmp_path, delimiter, comma):
    parsed = read(tmp_path, csv_bytes(rows(comma), delimiter))
    assert cts(parsed) == CTS
    assert [r["well"] for r in parsed["records"]] == [f"A{n}" for n in range(1, 9)]
    assert parsed["warnings"] == []


def test_a_quoted_decimal_comma_between_commas_is_read(tmp_path):
    table = [HEADER, *([*row[:3], f'"{row[3]}"'] for row in rows(True)[1:])]
    assert cts(read(tmp_path, csv_bytes(table, ","))) == CTS


def test_text_cells_with_a_decimal_comma_in_a_workbook_are_read(tmp_path):
    assert cts(read(tmp_path, xlsx_bytes(rows(True)), "plate.xlsx")) == CTS


def test_the_separator_line_of_excel_keeps_the_row_numbers_right(tmp_path):
    parsed = read(tmp_path, csv_bytes(rows(True), before="sep=;\r\n"))
    assert cts(parsed) == CTS
    assert parsed["records"][0]["row_number"] == 3


def test_names_in_the_older_text_encoding_of_excel_are_read(tmp_path):
    table = [[cell.replace("drug", "café 5 µM") for cell in row] for row in rows(True)]
    for encoding in ("cp1252", "utf-8", "utf-8-sig"):
        parsed = read(tmp_path, csv_bytes(table, encoding=encoding))
        assert {"café 5 µM.1", "café 5 µM.2"} < {sample for sample, _ in cts(parsed)}
        # Without UTF-8 the file does not say which letters it means, so the names are there to check.
        assert [("café 5 µM.1" in warning, "ctrl" in warning) for warning in parsed["warnings"]] == ([(True, False)] if encoding == "cp1252" else [])


def test_plain_names_in_the_older_encoding_need_no_check(tmp_path):
    table = [[*rows(True)[0], "Température"], *([*row, ""] for row in rows(True)[1:])]
    parsed = read(tmp_path, csv_bytes(table, encoding="cp1252"))
    assert cts(parsed) == CTS and parsed["warnings"] == []


def test_unicode_text_of_excel_is_read(tmp_path):
    parsed = read(tmp_path, csv_bytes(rows(True), "\t", "utf-16"))
    assert cts(parsed) == CTS and parsed["warnings"] == []


def test_a_semicolon_table_of_a_lab_workbook_is_read_too(tmp_path):
    """Two tables beside each other, as in lab workbooks: the other reader of CSV files."""
    table = [[*HEADER, "", *HEADER], *([*left, "", *right] for left, right in zip(rows(True)[1:5], rows(True)[5:]))]
    assert cts(read(tmp_path, csv_bytes(table))) == CTS


STANDARD, SPLIT = "Well,Sample Name,Target Name,CT", "A1,c,T,28,53"


@pytest.mark.parametrize("content", [
    "\n".join(",".join(row) for row in rows(True)),
    # The other table layouts: of Bio-Rad, of a lab workbook, and two tables beside each other.
    "Well,Fluor,Target,Content,Sample,Cq\nA1,FAM,T,Unkn,c,28,53",
    "Well,Gene,Sample,Ct\nA1,T,c,28,53",
    f"{STANDARD},,{STANDARD}\n{SPLIT},,A1,c,REF,18,07",
    # An empty last column, other text in the Ct column, and a footer with a point in it.
    f"{STANDARD},Comments\n{SPLIT},",
    f"{STANDARD}\nA2,c,T,n.d.\n{SPLIT}",
    f"{STANDARD}\n{SPLIT}\n\nSoftware,QS,v,1.5",
    # An instrument export with many columns.
    f"{STANDARD},{','.join(f'Column {n}' for n in range(60))}\n{SPLIT}{',' * 60}",
])
def test_a_comma_for_both_columns_and_decimals_is_refused_not_cut_off(tmp_path, content):
    """28,53 would become a Ct of 28, and every column after it would shift."""
    with pytest.raises(ValueError, match="comma both between the columns and inside the Ct values.*xlsx"):
        read(tmp_path, content.encode())


@pytest.mark.parametrize("below", ["", "\n\nx,y,z,3,4,5", "\nA2,c,T,Undetermined\n\nPassive,Reference,ROX,1,2"])
def test_whole_number_cts_are_read_whatever_stands_below_the_table(tmp_path, below):
    assert cts(read(tmp_path, f"{STANDARD}\nA1,c,REF,18\nA3,d,T,28{below}".encode()))["d", "T"] == 28


def test_a_note_beside_the_table_is_no_reason_to_refuse_it(tmp_path):
    table = [HEADER, *([*row, "2"] for row in rows(False)[1:])]
    assert cts(read(tmp_path, csv_bytes(table, ","))) == CTS


def test_a_file_without_results_is_still_explained(tmp_path):
    for content in (b"Transfection;Seeding\nLipofectamine;Harvest\n", b"\n", b""):
        assert read(tmp_path, content)["record_count"] == 0


def test_the_same_plate_gives_the_same_fold_changes_in_every_format(tmp_path, monkeypatch):
    monkeypatch.setattr(app_module, "DB_PATH", tmp_path / "qpcr.db")
    monkeypatch.setattr(app_module, "UPLOAD_DIR", tmp_path / "uploads")
    (tmp_path / "uploads").mkdir()
    app_module.init_db()
    client = TestClient(app_module.app)
    project = client.post("/api/projects", json={"name": "Formats"}).json()["id"]
    files = {"point.csv": csv_bytes(rows(False), ","), "european.csv": csv_bytes(rows(True)), "text.xlsx": xlsx_bytes(rows(True))}
    found = {}
    for name, content in files.items():
        upload = client.post(f"/api/projects/{project}/upload", files={"file": (name, content)})
        assert upload.status_code == 200, upload.text
        url = f"/api/projects/{project}/experiments/{upload.json()['id']}"
        controls = ["ctrl.1", "ctrl.2"]
        result = client.post(f"{url}/analyze-batch", json={
            "run_id": upload.json()["runs"][0]["id"], "target_assays": ["T"], "reference_assays": ["REF"], "baseline_samples": controls,
            "sample_groups": {sample: sample[:-2] for sample, _ in CTS}, "comparison_controls": {"drug": controls, "ctrl": controls}})
        assert result.status_code == 200, result.text
        found[name] = {s["sample"]: s["fold_change"] for s in client.get(f"{url}/analyses").json()[0]["result"]["samples"]}
    expected = 2 ** (((28.53 - 18.07) + (28.5 - 18.0)) / 2 - (25.25 - 18.4))
    assert found["point.csv"]["drug.1"] == pytest.approx(expected)
    assert found["european.csv"] == found["text.xlsx"] == found["point.csv"]
