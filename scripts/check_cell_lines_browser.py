"""Browser regression for two cell lines under the same condition names, using temporary storage.

One plate with p21 and scrmbl in HeLa and in HEK293; the cell line is recorded beside the names, not in them. The two
lines must stay apart in the setup, the calculation, the figures and the Excel file. Build the frontend first.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import os
from pathlib import Path
import tempfile

from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright

from check_replicates_browser import ROOT, start_server

# dCt of the target per culture: p21 is 8x lower in HeLa and 2x lower in HEK293.
LEVEL = {('HeLa', 'scrmbl'): 5, ('HeLa', 'p21'): 8, ('HEK293', 'scrmbl'): 9, ('HEK293', 'p21'): 10}
FOLD = {'HeLa · p21': 1 / 8, 'HeLa · scrmbl': 1, 'HEK293 · p21': 1 / 2, 'HEK293 · scrmbl': 1}


def synthetic_plate() -> bytes:
    text = io.StringIO()
    sheet = csv.writer(text)
    sheet.writerow(['Well', 'Sample Name', 'Target Name', 'CT'])
    for i, ((line, condition), level) in enumerate(LEVEL.items()):
        for culture in (1, 2, 3):
            for g, gene in enumerate(('SCN1A', 'GAPDH')):
                for well in range(2):
                    ct = 18 + (level + (culture - 2) * .3 if gene == 'SCN1A' else 0)
                    sheet.writerow([f'{chr(65 + i * 2 + g)}{culture * 2 + well}', f'{line[:2]} {condition}.{culture}', gene, ct])
    return text.getvalue().encode()


def record_cell_lines(page, path: str) -> None:
    """The names say "He p21" and "HE p21"; the scientist gives both the condition p21 and records the line."""
    known = page.request.get(path).json()['sample_instances']
    changes = {key: {**m, 'condition': m['condition'][3:], 'series': m['condition'][3:], 'cell_line': 'HeLa' if m['condition'].startswith('He') else 'HEK293'} for key, m in known.items()}
    saved = page.request.patch(f'{path}/sample-instances', data=changes)
    assert saved.ok, saved.text()


def open_experiment(page, base: str) -> str:
    project = page.request.post(base + '/api/projects', data={'name': 'Lines'}).json()['id']
    upload = page.request.post(f'{base}/api/projects/{project}/upload', multipart={'name': 'Two lines', 'file': {'name': 'lines.csv', 'mimeType': 'text/csv', 'buffer': synthetic_plate()}})
    assert upload.ok, upload.text()
    path = f"{base}/api/projects/{project}/experiments/{upload.json()['id']}"
    record_cell_lines(page, path)
    page.goto(base)
    page.get_by_text('Two lines', exact=True).first.click()
    return path


def check_setup(page, shot) -> None:
    """Every condition gets the control of its own cell line; another line is allowed, and said."""
    page.get_by_role('button', name='Set up analysis', exact=True).click()
    expect(page.locator('.check-samples-table tbody tr')).to_have_count(12)
    shot('samples')
    page.get_by_role('button', name='Save and go to step 2', exact=True).click()
    expect(page.get_by_role('heading', name='Choose what to compare', exact=True)).to_be_visible()
    shot('comparisons')
    for line in ('HeLa', 'HEK293'):
        found = page.get_by_label(f'Compare {line} · p21 with', exact=True).locator('option:checked').inner_text()
        assert f'{line} · scrmbl' in found, found
    choice = page.get_by_label('Compare HEK293 · p21 with', exact=True)
    choice.select_option('HeLa · scrmbl')
    warning = page.get_by_text('Different cell line: HEK293 is compared with HeLa.')
    expect(warning).to_be_visible()
    shot('warning')
    choice.select_option('HEK293 · scrmbl')
    expect(warning).to_have_count(0)
    page.get_by_role('button', name='Save and go to step 3', exact=True).click()
    shot('review')
    page.get_by_role('button', name='Calculate expression', exact=True).click()
    expect(page.locator('.status-bar')).to_contain_text('Expression saved', timeout=20000)


def check_results(page, path: str, shot) -> None:
    """The calculation, the chart, the heatmap and the Excel file keep the lines apart."""
    result = page.request.get(path).json()['analysis_result']
    groups = {g['condition']: g for g in result['statistics']['groups']}
    assert {name: g['n'] for name, g in groups.items()} == dict.fromkeys(FOLD, 3), groups
    middle = {s['sample']: s['fold_change'] for s in result['samples'] if s['sample'].endswith('.2')}
    assert {result['sample_groups'][name]: round(value, 6) for name, value in middle.items()} == FOLD, middle
    assert not result['comparison_warnings'] and not result.get('requires_context_review')
    assert 'out of date' not in page.locator('.main-panel').inner_text().lower()

    chart = page.get_by_role('img', name='SCN1A · normalized expression', exact=True)
    expect(chart.locator('[data-culture]')).to_have_count(12)
    assert chart.locator('[data-condition-n]').all_text_contents() == ['3'] * 4
    for line in ('HeLa', 'HEK293'):
        expect(chart).to_contain_text(line)
        expect(page.locator('.overview-heatmap')).to_contain_text(line)
    shot('results')
    exported = page.request.get(f'{path}/export.xlsx')
    assert exported.ok, exported.status
    rows = list(load_workbook(io.BytesIO(exported.body()), data_only=True)['Replicates'].iter_rows(values_only=True))
    assert {row[rows[0].index('Condition')] for row in rows[1:]} == set(FOLD)
    page.get_by_role('button', name='Plate & samples', exact=True).click()
    shot('plate')


def check(page, base: str, shots: Path | None) -> None:
    def shot(name: str) -> None:
        if shots:
            page.wait_for_timeout(300)
            page.screenshot(path=str(shots / f'lines-{name}.png'), full_page=True)

    path = open_experiment(page, base)
    check_setup(page, shot)
    check_results(page, path, shot)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--screenshots', type=Path, help='Folder for full-page screenshots.')
    args = parser.parse_args()
    assert (ROOT / 'frontend' / 'dist' / 'index.html').exists(), 'Run npm --prefix frontend run build first.'
    with tempfile.TemporaryDirectory(prefix='qpcr-lines-browser-') as temporary:
        server, base = start_server(Path(temporary))
        try:
            with sync_playwright() as playwright:
                chromium = os.environ.get('QPCR_TEST_CHROMIUM')
                browser = playwright.chromium.launch(headless=True, **({'executable_path': chromium} if chromium else {}))
                page = browser.new_context(viewport={'width': 1440, 'height': 1000}).new_page()
                errors: list[str] = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                check(page, base, args.screenshots)
                assert not errors, json.dumps(errors)
                browser.close()
            print('Browser passed: two cell lines with the same condition names stay apart in setup, controls, calculation, figure, heatmap and Excel; another line as control gives a warning.')
        finally:
            server.terminate()
            server.wait(timeout=15)


if __name__ == '__main__':
    main()
