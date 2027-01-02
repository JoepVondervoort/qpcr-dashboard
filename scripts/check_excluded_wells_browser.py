"""Browser regression for wells without a Ct among the samples, using temporary storage.

A plate like a real one: mastermix wells between the samples, and cultures of which some genes gave no Ct, one of them
a control culture. Excluding its wells makes the calculation possible; the fold changes and the Excel file are compared
with what this script works out from the file itself. Build the frontend first.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import os
from pathlib import Path
import re
from statistics import mean
import tempfile

from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright

from check_replicates_browser import ROOT, start_server

# Ct per gene, and the cultures (columns) in which it gave none.
GENES = {'CDKN1A': 28, 'SCN1A': 30, 'gapdh': 18}
SAMPLES = ['p21.1', 'p21.2', 'p21.3', 'SCRAMBLE.1', 'SCRAMBLE.2', 'SCRAMBLE.3']
FAILED = {('gapdh', 'SCRAMBLE.1'), ('SCN1A', 'SCRAMBLE.2'), ('CDKN1A', 'p21.3')}
MASTERMIX = 6
PLATE_SAMPLES = ['ctrl.1', 'ctrl.2', 'ctrl.3', 'drug.1', 'drug.2', 'drug.3']


def plate_rows() -> list[tuple[str, str, str, float | None]]:
    rows = []
    for g, (gene, base) in enumerate(GENES.items()):
        for s, sample in enumerate(SAMPLES):
            level = base + s * .2 - (3 if gene == 'CDKN1A' and sample.startswith('p21') else 0)
            rows += [(f'{chr(65 + g * 2 + r)}{s * 2 + c + 1}', sample, gene, None if (gene, sample) in FAILED else round(level + (r * 2 + c) * .05, 2))
                     for r in range(2) for c in range(2)]
    return [*rows, *[(f'G{i + 1}', 'MM', list(GENES)[i % 3], None) for i in range(MASTERMIX)]]


def synthetic_plate() -> bytes:
    text = io.StringIO()
    sheet = csv.writer(text)
    sheet.writerow(['Well', 'Sample Name', 'Target Name', 'CT'])
    sheet.writerows([well, sample, gene, 'Undetermined' if ct is None else ct] for well, sample, gene, ct in plate_rows())
    return text.getvalue().encode()


def fold_changes(gene: str, controls: list[str]) -> dict[str, float]:
    """2^-ddCt per culture from the wells of the file, without any workbench code."""
    def level(sample: str, assay: str) -> float | None:
        values = [ct for _, name, measured, ct in plate_rows() if (name, measured) == (sample, assay) and ct is not None]
        return mean(values) if values else None
    delta = {s: level(s, gene) - level(s, 'gapdh') for s in SAMPLES if level(s, gene) is not None and level(s, 'gapdh') is not None}
    return {s: 2 ** (mean(delta[c] for c in controls) - value) for s, value in delta.items()}


def open_experiment(page, base: str) -> str:
    project = page.request.post(base + '/api/projects', data={'name': 'Wells'}).json()['id']
    upload = page.request.post(f'{base}/api/projects/{project}/upload', multipart={'name': 'Empty wells', 'file': {'name': 'wells.csv', 'mimeType': 'text/csv', 'buffer': synthetic_plate()}})
    assert upload.ok, upload.text()
    page.goto(base)
    page.get_by_text('Empty wells', exact=True).first.click()
    page.get_by_role('button', name='Set up analysis', exact=True).click()
    return f"{base}/api/projects/{project}/experiments/{upload.json()['id']}"


def two_plates() -> list[dict]:
    """One run of two plates that use the same wells: REF on P1, T on P2. The T wells of drug.2 lie far apart."""
    def plate(name: str, gene: str, base: float) -> dict:
        rows = [(f'{"AB"[r]}{s + 1}', sample, gene, round(base + s * .1 + r * (2 if (gene, sample) == ('T', 'drug.2') else .1), 2))
                for s, sample in enumerate(PLATE_SAMPLES) for r in range(2)]
        text = io.StringIO()
        csv.writer(text).writerows([('Well', 'Sample Name', 'Target Name', 'CT'), *rows])
        return {'name': f'{name}.csv', 'mimeType': 'text/csv', 'buffer': text.getvalue().encode()}
    return [plate('P1', 'REF', 18), plate('P2', 'T', 26)]


def well(page, name: str):
    return page.locator('.culture-map').get_by_role('button', name=re.compile(f'^{name}:'))


def exclusions(page, path: str) -> dict[str, str]:
    """well -> reason, as saved."""
    return {json.loads(key)[3]: reason for key, reason in page.request.get(path).json()['measurement_exclusions'].items()}


def check_picking(page, path: str, shot) -> None:
    """Wells are picked on the plate by dragging, by click and with the keyboard; each exclusion has a reason and can be undone."""
    panel, start = page.locator('.exclude-panel'), page.get_by_role('button', name='Exclude wells', exact=True)
    start.click()
    top = well(page, 'A1').evaluate('(node)=>node.getBoundingClientRect().top+scrollY')
    well(page, 'E7').hover()
    page.mouse.down()
    well(page, 'F8').hover()
    page.mouse.up()
    expect(panel).to_contain_text('4 wells chosen')
    expect(panel.get_by_label('Reason')).to_have_value('No Ct')
    # A well that gave a Ct is only excluded for a reason of the scientist's own.
    well(page, 'A1').click()
    expect(panel.get_by_label('Reason')).to_have_value('')
    expect(panel.get_by_role('button', name='Exclude 5 wells')).to_be_disabled()
    assert well(page, 'A1').evaluate('(node)=>node.getBoundingClientRect().top+scrollY') == top, 'The plate may not move while wells are picked.'
    well(page, 'A1').focus()
    page.keyboard.press('Enter')
    expect(panel).to_contain_text('4 wells chosen')
    expect(well(page, 'G1')).to_have_count(0)
    shot('picking')
    panel.get_by_label('Reason').fill('Mastermix only')
    panel.get_by_role('button', name='Exclude 4 wells').click()
    expect(panel).to_have_count(0)
    assert exclusions(page, path) == dict.fromkeys(('E7', 'E8', 'F7', 'F8'), 'Mastermix only')
    listed = page.locator('.excluded-wells')
    listed.locator('summary').click()
    expect(listed).to_contain_text('SCRAMBLE · culture 1: gapdh E7–F8 · Mastermix only')
    shot('excluded')
    listed.get_by_role('button', name='Include SCRAMBLE · culture 1: gapdh again').click()
    expect(listed).to_have_count(0)
    # The message about a gene excludes its empty wells at once.
    page.get_by_role('button', name='Exclude 4 wells of CDKN1A without a Ct').click()
    expect(page.locator('.gene-notices')).not_to_contain_text('CDKN1A: no usable Ct')
    assert set(exclusions(page, path)) == {'A5', 'A6', 'B5', 'B6'}


def check_control(page, path: str, shot) -> None:
    """A control culture without a reference Ct stops step 2 until its wells are excluded, without losing the setup."""
    page.get_by_role('button', name='Save and go to step 2', exact=True).click()
    page.get_by_label('Compare treatments with', exact=True).select_option(label='SCRAMBLE')
    following, problem = page.get_by_role('button', name='Save and go to step 3', exact=True), page.locator('.setup-summary')
    expect(following).to_be_disabled()
    expect(problem).to_contain_text('The reference gene gapdh has no Ct in SCRAMBLE.1, a control culture.')
    expect(problem).to_contain_text('The control then uses 2 of its 3 cultures.')
    # A target gene that failed in a control culture is a question too, but stops nothing.
    target = page.locator('.open-gaps')
    expect(target).to_contain_text('SCN1A has no Ct in SCRAMBLE.2, a control culture. Until you decide, SCN1A gets no fold change.')
    shot('blocked')
    problem.get_by_role('button', name='Exclude these 4 wells').click()
    expect(problem).to_have_count(0)
    target.get_by_role('button', name='Exclude these 4 wells').click()
    expect(target).to_have_count(0)
    expect(page.locator('.comparison-table tr[data-control]')).to_contain_text('gapdh: wells excluded in 1 culture')
    shot('decided')
    following.click()
    page.get_by_role('button', name='Calculate expression', exact=True).click()
    expect(page.locator('.status-bar')).to_contain_text('Expression saved', timeout=20000)
    assert len(exclusions(page, path)) == 12


def check_results(page, path: str, shot) -> None:
    used = {'CDKN1A': ['SCRAMBLE.2', 'SCRAMBLE.3'], 'SCN1A': ['SCRAMBLE.3']}
    results = {v['result']['target_assay']: v['result'] for v in page.request.get(f'{path}/analyses').json()}
    exported = page.request.get(f'{path}/export.xlsx')
    assert exported.ok, exported.status
    header, *lines = load_workbook(io.BytesIO(exported.body()), data_only=True)['Replicates'].iter_rows(values_only=True)
    for gene, controls in used.items():
        expected = fold_changes(gene, controls)
        found = {s['sample']: s['fold_change'] for s in results[gene]['samples'] if s['fold_change'] is not None}
        assert found.keys() == expected.keys() and all(abs(found[s] - expected[s]) < 1e-9 for s in expected), (gene, found, expected)
        assert results[gene]['effective_baseline_samples'] == controls
        names = [str(name) for name in header]
        gene_at, culture_at, fold_at = (next(i for i, name in enumerate(names) if name.startswith(start)) for start in ('Gene', 'Culture', 'Fold change'))
        cells = {row[culture_at]: row[fold_at] for row in lines if row[gene_at] == gene and isinstance(row[fold_at], (int, float))}
        assert cells.keys() == expected.keys() and all(abs(cells[s] - expected[s]) < 1e-6 for s in expected), (gene, cells, expected)
    page.get_by_label('Inspect gene', exact=True).select_option('CDKN1A')
    expect(page.locator('.figure-card').first).to_contain_text('The control uses 2 of its 3 cultures: the gapdh wells of SCRAMBLE.1 were excluded.')
    shot('results')


def check_two_plates(page, base: str, shot) -> None:
    """The wells of the gene that was clicked are excluded, also on the plate that is not shown, and a reason typed in the QC review undoes none of it."""
    project = page.request.post(base + '/api/projects', data={'name': 'Plates'}).json()['id']
    # Playwright takes one file per field name, so the second plate is added to the run of the first.
    first, second = two_plates()
    upload = page.request.post(f'{base}/api/projects/{project}/upload', multipart={'name': 'Two plates', 'files': first})
    assert upload.ok, upload.text()
    path = f"{base}/api/projects/{project}/experiments/{upload.json()['id']}"
    added = page.request.post(f'{path}/plates', multipart={'combine_into': upload.json()['runs'][0]['id'], 'files': second})
    assert added.ok, added.text()
    genes = lambda: {(json.loads(key)[3], json.loads(key)[4]): reason for key, reason in page.request.get(path).json()['measurement_exclusions'].items()}
    page.goto(base)
    page.get_by_text('Two plates', exact=True).first.click()
    # A reason is typed in the QC review and not saved yet.
    page.get_by_role('button', name='QC review', exact=True).click()
    page.locator('.quality-list button').filter(has_text='drug.2').first.click()
    typed = page.locator('.quality-detail input[aria-label^="Exclusion reason"]').first
    typed.fill('Outlier')
    page.get_by_role('button', name='Set up analysis', exact=True).click()
    shown = page.get_by_label('Plate shown beside the samples')
    expect(shown.locator('option:checked')).to_have_text('P1')
    well(page, 'A1').click()
    page.get_by_role('button', name=re.compile(r'^Exclude wells of T in ctrl · culture 1 on P2$')).click()
    expect(shown.locator('option:checked')).to_have_text('P2')
    panel = page.locator('.exclude-panel')
    expect(panel).to_contain_text('2 wells chosen')
    panel.get_by_label('Reason').fill('Bubble')
    shot('two-plates')
    panel.get_by_role('button', name='Exclude 2 wells').click()
    expect(panel).to_have_count(0)
    assert genes() == {('A1', 'T'): 'Bubble', ('B1', 'T'): 'Bubble'}
    page.get_by_role('button', name=re.compile('^Back to ')).click()
    expect(typed).to_have_value('Outlier')
    page.get_by_role('button', name='Save exclusions', exact=True).click()
    expect(page.locator('.quality-panel')).to_contain_text('Exclusions saved')
    assert genes() == {('A1', 'T'): 'Bubble', ('B1', 'T'): 'Bubble', ('A5', 'T'): 'Outlier'}


def check(page, base: str, shots: Path | None) -> None:
    def shot(name: str) -> None:
        if shots:
            page.wait_for_timeout(300)
            page.screenshot(path=str(shots / f'wells-{name}.png'), full_page=True)

    path = open_experiment(page, base)
    check_picking(page, path, shot)
    check_control(page, path, shot)
    check_results(page, path, shot)
    check_two_plates(page, base, shot)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--screenshots', type=Path, help='Folder for full-page screenshots.')
    args = parser.parse_args()
    assert (ROOT / 'frontend' / 'dist' / 'index.html').exists(), 'Run npm --prefix frontend run build first.'
    with tempfile.TemporaryDirectory(prefix='qpcr-wells-browser-') as temporary:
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
            print('Browser passed: wells picked on the plate by dragging, click and keyboard, excluded with a reason and included again; a control culture without a Ct stops the calculation until its wells are excluded; fold changes, the note and the Excel file rest on the remaining control cultures; on two plates the right wells are excluded, and an unsaved QC reason undoes nothing.')
        finally:
            server.terminate()
            server.wait(timeout=15)


if __name__ == '__main__':
    main()
