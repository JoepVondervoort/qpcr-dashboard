"""Browser regression for concentration-matched controls, using temporary storage.

Build the frontend first. Optionally pass --workbook with a local instrument file;
the default is a synthetic three-dose experiment. No research files are committed.
"""
from __future__ import annotations

import argparse
import os
import re
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

from openpyxl import Workbook
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def synthetic_workbook(path: Path):
    book = Workbook()
    sheet = book.active
    sheet.append(['Well Position', 'Sample Name', 'Target Name', 'CT'])
    index = 0
    for dose, baseline in [(50, 3), (150, 9), (200, 14)]:
        for condition in ['SCN1A', 'Scrambled']:
            for replicate in [1, 2]:
                for assay in ['SCN1A', 'GAPDH', 'RPL32']:
                    for technical in range(2):
                        ct = 20 + (baseline + replicate / 5 - (2 if condition == 'SCN1A' else 0) if assay == 'SCN1A' else 0) + technical / 10
                        missing = (dose == 150 and condition == 'SCN1A' and replicate == 2 and assay == 'SCN1A') or (assay == 'RPL32' and (condition, replicate, technical) != ('Scrambled', 1, 0))
                        sheet.append([f'{chr(65 + index // 24)}{index % 24 + 1}', f'{condition}_{dose}nM.{replicate}', assay, 'Undetermined' if missing else ct])
                        index += 1
    sheet.append(['D1', 'H2O', 'SCN1A', 'Undetermined'])
    book.save(path)


def check_linked_plate(page, detail):
    """A culture and its wells select each other; a well without a Ct never looks like one with a Ct."""
    records = [record for record in detail['raw_records'] if re.search(r'Scrambled_150 ?nM\.2$', record['sample'])]
    row = page.locator('.check-samples-table tr').filter(has_text=re.compile(r'Scrambled_150 ?nM\.2'))
    pressed = page.locator('.culture-map button[aria-pressed="true"]')
    row.get_by_role('button', name='Culture 2', exact=True).click()
    expect(pressed).to_have_count(len(records))
    expect(page.locator('.culture-detail')).to_contain_text(records[0]['sample'])
    without_ct = sum(record['ct'] is None for record in records)
    assert without_ct and page.locator('.culture-map button[aria-pressed="true"][data-signal="none"]').count() == without_ct
    row.get_by_role('button', name='Culture 2', exact=True).click()
    expect(pressed).to_have_count(0)
    page.locator(f'.culture-map button[aria-label^="{records[0]["well"]}:"]').click()
    expect(row).to_have_attribute('data-selected', 'true')
    page.get_by_role('button', name='Show RPL32 on the plate', exact=True).click()
    expect(pressed).to_have_count(0)
    biological = [r for r in detail['raw_records'] if r['assay'] == 'RPL32' and 'nM' in r['sample']]
    expect(page.locator('.culture-map button:not([data-dim])')).to_have_count(len(biological))
    page.get_by_role('button', name='Show all genes', exact=True).click()


def open_unnamed(page, base, project, folder, name, wells):
    """Import a stability plate without sample names; wells = {(row, gene): number of wells}. Returns its API address."""
    book, path = Workbook(), folder / f'{name} housekeeping genes stability.xlsx'  # the name makes the workbench ask if this is a stability experiment
    book.active.append(['Well Position', 'Sample Name', 'Target Name', 'CT'])
    for (row, assay), count in wells.items():
        for column in range(1, count + 1):
            book.active.append([f'{row}{column}', None, assay, 20 + ((column + 1) // 2 * 7 % 5) / 2 + (column % 2) / 20])
    book.active.title = 'Results'
    book.save(path)
    upload = {'name': path.name, 'mimeType': 'application/octet-stream', 'buffer': path.read_bytes()}
    response = page.request.post(f'{base}/api/projects/{project}/upload', multipart={'name': name, 'file': upload})
    assert response.ok, response.text()
    address = f"{base}/api/projects/{project}/experiments/{response.json()['id']}"
    # A clear pattern is numbered on import. Undone, the experiment is like one from before the numbering existed.
    if any(record['sample'] != 'Unassigned sample' for record in page.request.get(address).json()['raw_records']):
        undone = page.request.delete(f'{address}/number-samples')
        assert undone.ok, undone.text()
    page.goto(base)
    page.get_by_role('button', name=re.compile(name)).last.click()
    page.get_by_role('button', name=re.compile('^Yes')).first.click()
    return address


def check_read_stability(page, base, project, folder):
    """A clear plate pattern gives the stability figures at once, says so, and saves nothing."""
    address = open_unnamed(page, base, project, folder, 'Clear pattern', {('A', 'GAPDH'): 12, ('C', 'RPL32'): 12, ('E', 'ACTB'): 12})
    page.get_by_role('button', name='Overview', exact=True).click()
    expect(page.locator('.stability-reading')).to_contain_text('Based on sample numbers read from the plate')
    spread = page.locator('.stability-card').filter(has_text='Ct of each gene across samples')
    expect(spread.locator('svg').first.locator('[data-sample]')).to_have_count(3 * 6)
    expect(page.get_by_role('img', name=re.compile('^geNorm M')).first).to_be_visible()
    expect(page.get_by_role('img', name=re.compile('^Pairwise variation')).first).to_be_visible()
    expect(spread.locator('.figure-legend-text')).to_contain_text('n = 6 samples')
    with page.expect_download() as waiting:
        spread.get_by_role('button', name='Download Ct per gene SVG', exact=True).click()
    assert '<svg' in Path(waiting.value.path()).read_text()
    assert {record['sample'] for record in page.request.get(address).json()['raw_records']} == {'Unassigned sample'}


def check_unnamed_stability(page, base, project, folder):
    """Without a clear pattern the experiment still shows its wells, without claiming a culture, a mean, an n or a ranking."""
    open_unnamed(page, base, project, folder, 'Unnamed wells', {('A', 'GAPDH'): 6, ('C', 'RPL32'): 9})
    page.get_by_role('button', name='All genes', exact=True).click()
    figures = page.locator('.figure-card')
    expect(figures).to_have_count(2)
    for figure in figures.all():
        expect(figure.locator('svg').first).to_contain_text(re.compile('[69] wells'))
        expect(figure.locator('[data-culture]')).to_have_count(0)
    page.get_by_role('button', name='Overview', exact=True).click()
    expect(page.locator('.stability-summary')).to_contain_text('The wells have no sample names yet')
    expect(page.get_by_role('img', name=re.compile('^geNorm M'))).to_have_count(0)
    expect(page.locator('.figure-card')).to_have_count(2)


def check_own_dose(page):
    """A dose corrected for one culture shows at that culture, and does not pass for the dose of its whole condition."""
    page.get_by_text('Individual samples & optional fields', exact=True).click()
    page.locator('.individual-samples-table tr').filter(has_text=re.compile(r'Scrambled_150 ?nM\.2')).get_by_label(re.compile(r'^Concentration \(nM\)')).fill('175')
    row = page.locator('.check-samples-table tr').filter(has_text=re.compile(r'Scrambled_150 ?nM\.2'))
    expect(row.locator('.culture-own')).to_have_text('175 nM')
    expect(page.locator('.check-samples-table').get_by_placeholder('mixed', exact=True)).to_have_count(1)
    page.get_by_role('button', name='Discard edits', exact=True).click()
    expect(page.locator('.culture-own')).to_have_count(0)
    page.get_by_text('Individual samples & optional fields', exact=True).click()


def check_culture_view(page):
    """Each treatment stands beside its control at the same dose, without invented culture-plate positions."""
    page.get_by_role('button', name='Back to results', exact=True).click()
    page.get_by_role('button', name='Plate & samples', exact=True).click()
    page.get_by_role('tab', name='Cell culture', exact=True).click()
    expect(page.locator('.culture-block > h4')).to_have_text(['50 nM', '150 nM', '200 nM'])
    for block in page.locator('.culture-block').all():
        expect(block.locator('h5')).to_have_text([re.compile('^SCN1A'), re.compile('^Scrambled.*control$')])
    expect(page.locator('.culture-circle')).to_have_count(12)
    expect(page.locator('.gene-notices')).to_contain_text('RPL32 is not used as a reference gene.')
    expect(page.get_by_label('Culture vessel')).to_have_count(0)
    page.locator('.culture-circle').first.click()
    expect(page.locator('.culture-details')).to_contain_text('GAPDH')
    page.get_by_role('button', name='Show RPL32 on the plate', exact=True).click()
    expect(page.get_by_label('Gene on the plate', exact=True)).to_have_value('RPL32')


def check_comma_doses(page, base, project):
    """A comma with one meaning is read; otherwise the dose stays empty, both readings are named, and the names stay as typed, so drug 1 and drug 2 stay apart."""
    names = ['drug 0,5 nM', 'drug 1,50 nM', 'drug 2,50 nM', 'ctrl 50 nM']
    wells = [f'{"ABCD"[g * 2 + r]}{c * 2 + k + 1};{name}.{k + 1};{gene};{base_ct + c},{k}{r}' for g, (gene, base_ct) in enumerate([('T', 26), ('GAPDH', 18)])
             for c, name in enumerate(names) for k in range(2) for r in range(2)]
    upload = page.request.post(f'{base}/api/projects/{project}/upload', multipart={'name': 'Comma doses', 'file': {
        'name': 'doses.csv', 'mimeType': 'text/csv', 'buffer': '\n'.join(['Well;Sample Name;Target Name;CT', *wells]).encode()}})
    assert upload.ok, upload.text()
    fields = page.locator('.condition-cell')
    def expect_fields(expected):
        expect(fields).to_have_count(len(expected))
        for cell, (treatment, dose) in zip(fields.all(), expected):
            expect(cell.locator('input').nth(0)).to_have_value(treatment)
            expect(cell.locator('input').nth(1)).to_have_value(dose)
    def open_setup():
        page.goto(base)
        page.get_by_text('Comma doses', exact=True).first.click()
        page.get_by_role('button', name='Set up analysis', exact=True).click()
    open_setup()
    expect_fields([('drug', '0.5'), ('drug 1,50 nM', ''), ('drug 2,50 nM', ''), ('ctrl', '50')])
    expect(page.locator('.name-checks')).to_contain_text('“2,50 nM” can be read in more than one way (2.5 nM or 50 nM)')
    for row in (1, 2):
        fields.nth(row).locator('input').nth(1).fill('50')
    page.get_by_role('button', name='Save and go to step 2', exact=True).click()
    for name in ('drug 1,50 nM', 'drug 2,50 nM'):
        expect(page.locator('.comparison-table tbody tr > :first-child').filter(has_text=name)).to_have_count(1)
    open_setup()
    expect_fields([('drug', '0.5'), ('drug 1,50 nM', '50'), ('drug 2,50 nM', '50'), ('ctrl', '50')])


def check_comma_times(page, base, project):
    """“0,5 h” is read; “1,5 h” is asked about beside the dose, and the answer puts both on one time course."""
    names = ['drug 0,5 h', 'drug 1,5 h', 'ctrl 24 h']
    wells = [f'{"ABCD"[g * 2 + r]}{c * 2 + k + 1};{name}.{k + 1};{gene};{base_ct + c},{k}{r}' for g, (gene, base_ct) in enumerate([('T', 26), ('GAPDH', 18)])
             for c, name in enumerate(names) for k in range(2) for r in range(2)]
    upload = page.request.post(f'{base}/api/projects/{project}/upload', multipart={'name': 'Comma times', 'file': {
        'name': 'times.csv', 'mimeType': 'text/csv', 'buffer': '\n'.join(['Well;Sample Name;Target Name;CT', *wells]).encode()}})
    assert upload.ok, upload.text()
    fields = page.locator('.condition-cell')
    times = page.locator('.condition-time input')
    def open_setup():
        page.goto(base)
        page.get_by_text('Comma times', exact=True).first.click()
        page.get_by_role('button', name='Set up analysis', exact=True).click()
    def expect_times(treatments, answers):
        expect(fields).to_have_count(len(names))
        for cell, treatment in zip(fields.all(), treatments):
            expect(cell.locator('input').first).to_have_value(treatment)
        expect(times).to_have_count(len(answers))
        for field, answer in zip(times.all(), answers):
            expect(field).to_have_value(answer)
    open_setup()
    expect_times(['drug', 'drug 1,5 h', 'ctrl'], ['0.5', ''])
    expect(page.locator('.name-checks')).to_contain_text('“1,5 h” can be read in more than one way (Hour 1.5 or Hour 5); enter the time point')
    times.nth(1).fill('1.5')
    expect(fields.nth(1).locator('input').first).to_have_value('drug')
    times.nth(1).fill('')
    expect(fields.nth(1).locator('input').first).to_have_value('drug 1,5 h')
    # A new treatment typed while the time is still in it: the time leaves the series all the same.
    fields.nth(1).locator('input').first.fill('siRNA 1,5 h')
    times.nth(1).fill('1.5')
    page.get_by_role('button', name='Save and go to step 2', exact=True).click()
    for name in ('drug · Hour 0.5', 'siRNA · Hour 1.5', 'ctrl · Hour 24'):
        expect(page.locator('.comparison-table tbody tr > :first-child').filter(has_text=name)).to_have_count(1)
    open_setup()
    expect_times(['drug', 'siRNA', 'ctrl'], ['0.5', '1.5'])
    assert {m['series'] for m in page.request.get(f"{base}/api/projects/{project}/experiments/{upload.json()['id']}").json()['sample_instances'].values()} == {'drug', 'siRNA', 'ctrl'}
    expect(page.locator('.name-checks')).to_have_count(0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--workbook', type=Path)
    parser.add_argument('--screenshot', type=Path)
    args = parser.parse_args()
    assert (ROOT / 'frontend' / 'dist' / 'index.html').exists(), 'Run npm --prefix frontend run build first.'
    with tempfile.TemporaryDirectory(prefix='qpcr-concentration-browser-') as temporary:
        scratch = Path(temporary)
        workbook = args.workbook.resolve() if args.workbook else scratch / 'synthetic-concentrations.xlsx'
        if not args.workbook:
            synthetic_workbook(workbook)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        base = f'http://127.0.0.1:{port}'
        log = scratch / 'server.log'
        with log.open('w') as output:
            server = subprocess.Popen([sys.executable, '-m', 'backend', '--no-browser', '--port', str(port),
                                       '--data-dir', str(scratch / 'store')], cwd=ROOT, stdout=output, stderr=subprocess.STDOUT)
        http = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            deadline = time.monotonic() + 30
            while True:
                if server.poll() is not None:
                    raise RuntimeError(log.read_text())
                try:
                    http.open(base + '/api/health', timeout=1).close()
                    break
                except OSError:
                    if time.monotonic() > deadline:
                        raise RuntimeError(log.read_text())
                    time.sleep(.1)
            with sync_playwright() as playwright:
                options = {'headless': True}
                if os.environ.get('QPCR_TEST_CHROMIUM'):
                    options['executable_path'] = os.environ['QPCR_TEST_CHROMIUM']
                browser = playwright.chromium.launch(**options)
                page = browser.new_page(viewport={'width': 1440, 'height': 1100})
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.goto(base)
                page.get_by_role('button', name='Upload your first results', exact=True).click()
                page.get_by_label('File', exact=True).set_input_files(workbook)
                page.get_by_role('button', name='Create project and import', exact=True).click()
                expect(page.locator('.status-bar')).to_contain_text('Imported', timeout=20000)
                project = page.request.get(base + '/api/projects').json()[0]
                experiment = project['experiments'][0]
                path = base + f"/api/projects/{project['id']}/experiments/{experiment['id']}"
                detail = page.request.get(path).json()
                doses = {m['concentration_nm'] for m in detail['sample_instances'].values() if m.get('role') != 'technical_control'}
                assert doses == {50, 150, 200}
                def continue_setup(step=2):
                    button = page.get_by_role('button', name=f'Save and go to step {step}', exact=True)
                    expect(button).to_be_enabled()
                    button.click()
                def choose_scrambled():
                    selector = page.get_by_label('Compare treatments with', exact=True)
                    option = selector.locator('option').filter(has_text=re.compile(r'^Scrambled')).first
                    selector.select_option(option.get_attribute('value'))
                def screenshot(suffix):
                    if args.screenshot:
                        page.locator('.setup-flow').screenshot(path=str(args.screenshot.with_stem(args.screenshot.stem + suffix)))
                page.get_by_role('button', name='Set up analysis', exact=True).click()
                expect(page.get_by_role('button', name='Check samples', exact=True)).to_have_attribute('aria-current', 'step')
                # Six conditions, each with a row for both of its cultures.
                expect(page.locator('.check-samples-table tbody')).to_have_count(6)
                expect(page.locator('.check-samples-table tbody tr')).to_have_count(12)
                expect(page.get_by_role('button', name='Choose comparisons', exact=True)).to_have_attribute('title', re.compile('Opens when you save step 1'))
                inputs = page.locator('input[aria-label^="Concentration (nM) for group"]')
                assert set(inputs.evaluate_all('(nodes)=>nodes.map(node=>node.value)')) == {'50', '150', '200'}
                expect(page.locator('.sample-details-editor')).not_to_have_attribute('open', '')
                expect(page.locator('.mapping-bulk')).to_have_count(0)
                expect(page.locator('.setup-qc-note')).to_contain_text('H2O')
                # One message for the gene that failed, with what to do about it, and one for the culture without SCN1A.
                notices = page.locator('.gene-notices')
                expect(notices.locator('li')).to_have_count(2)
                expect(notices).to_contain_text('RPL32 hardly worked: a Ct in only')
                expect(notices).to_contain_text('Untick it in step 2')
                expect(notices).to_contain_text('SCN1A: no usable Ct in 1 of 12 cultures.')
                check_linked_plate(page, detail)
                check_own_dose(page)
                assert page.get_by_role('button', name='Calculate expression', exact=True).count() == 0
                assert page.get_by_role('button', name='Overview', exact=True).count() == 0
                screenshot('-samples')
                # A failed save must retain edits. Original sample names remain unchanged.
                first_treatment = page.locator('input[aria-label^="Treatment for group"]').first
                original_label = first_treatment.input_value()
                first_treatment.fill(original_label + ' treatment')
                page.route('**/sample-instances', lambda route: route.fulfill(status=500, json={'detail':'Temporary test failure'}))
                continue_setup()
                expect(page.locator('.sample-setup [role="alert"]')).to_contain_text('Temporary test failure')
                expect(first_treatment).to_have_value(original_label + ' treatment')
                page.unroute('**/sample-instances')
                first_treatment.fill(original_label)
                continue_setup()
                expect(page.get_by_role('heading', name='Choose what to compare', exact=True)).to_be_visible()
                assert {r['sample'] for r in page.request.get(path).json()['raw_records']} == {r['sample'] for r in detail['raw_records']}
                selector = page.get_by_label('Compare treatments with', exact=True)
                assert 'Scrambled' in selector.locator('option:checked').inner_text()
                # Recognizing a reference gene's name must not hide missing values in controls.
                expect(page.get_by_label('Use RPL32 as reference', exact=True)).to_be_checked()
                expect(page.get_by_role('button', name='Save and go to step 3', exact=True)).to_be_disabled()
                expect(page.locator('.setup-summary')).to_contain_text('The reference gene RPL32 has no Ct in')
                for row in page.locator('.comparison-table tr[data-control]').all():
                    expect(row).to_contain_text('Control: RPL32: no usable Ct in 1 sample')
                    assert 'Ready' not in row.inner_text()
                screenshot('-blocked-references')
                chosen_references = ['GAPDH', 'c1orf43'] if args.workbook else ['GAPDH']
                for gene in {r['assay'] for r in detail['raw_records']}:
                    page.get_by_label(f'Use {gene} as reference', exact=True).set_checked(gene in chosen_references)
                every_gene = page.get_by_label('Calculate every non-reference gene', exact=True)
                if every_gene.is_visible():
                    every_gene.uncheck()
                    page.get_by_label('Target gene', exact=True).select_option('SCN1A')
                expect(page.locator('.comparison-table tbody tr')).to_have_count(6)
                expect(page.locator('.comparison-table tr[data-control]')).to_have_count(3)
                expect(page.get_by_role('region', name='Replicates and significance test', exact=True)).to_contain_text('per condition: this is n')
                # Another dose may be chosen as the control, but never without a warning.
                row150 = page.locator('.comparison-table select').nth(1)
                assert '150' in row150.get_attribute('aria-label')
                dose50 = row150.locator('option').filter(has_text=re.compile(r'Scrambled.*50 ?nM')).first
                row150.select_option(dose50.get_attribute('value'))
                expect(page.locator('.comparison-table')).to_contain_text('Different concentration: 150 nM is compared with 50 nM')
                expect(page.get_by_role('button', name='Save and go to step 3', exact=True)).to_be_enabled()
                expect(selector.locator('option:checked')).to_have_text('Chosen per condition')
                choose_scrambled()
                screenshot('-comparisons')
                continue_setup(3)
                expect(page.get_by_role('heading', name='Review your analysis', exact=True)).to_be_visible()
                saved = page.request.get(path).json()
                draft = saved['analysis_setup_drafts'][detail['parsed_summary']['runs'][0]['id']]
                assert draft['analysisConfig']['referenceAssays'] == chosen_references
                assert len(draft['baselineSamples']) == 6
                assert not saved['analysis_result']
                assert page.request.get(path + '/analyses').json() == []
                # Reload restores saved comparison choices, without computing results.
                page.reload()
                page.locator('.experiment-open').first.click()
                page.get_by_role('button', name='Set up analysis', exact=True).click()
                continue_setup()
                expect(page.get_by_label('Use GAPDH as reference', exact=True)).to_be_checked()
                expect(page.get_by_label('Use RPL32 as reference', exact=True)).not_to_be_checked()
                assert 'Scrambled' in page.get_by_label('Compare treatments with', exact=True).locator('option:checked').inner_text()
                continue_setup(3)
                expect(page.locator('.analysis-review-facts')).to_contain_text('3 conditions compared with 3 controls')
                screenshot('-review')
                page.set_viewport_size({'width':390,'height':844})
                assert page.evaluate('document.body.scrollWidth') <= 391
                screenshot('-mobile-review')
                page.set_viewport_size({'width':1440,'height':1100})
                page.get_by_role('button', name='Calculate expression', exact=True).click()
                expect(page.locator('.status-bar')).to_contain_text('Expression saved', timeout=20000)
                calculated = page.request.get(path).json()
                result = calculated['analysis_result']
                assert result['baseline_matching'] == 'condition'
                assert len(result['baseline_groups']) == 3
                assert all(len(group['effective_baseline_samples']) == 2 for group in result['baseline_groups'])
                assert all(contrast['control_n'] == 2 for contrast in result['statistics']['comparisons'])
                assert len(result['statistics']['groups']) == 6
                assert not calculated['analysis_setup_drafts']
                by_name = {r['sample']: r for r in result['samples']}
                for row in result['samples']:
                    assert all(by_name[name]['concentration_nm'] == row['concentration_nm'] for name in row['baseline_samples'])
                page.get_by_role('button', name='Set up analysis', exact=True).click()
                page.set_viewport_size({'width':390,'height':844})
                assert page.evaluate('document.body.scrollWidth') <= 391
                screenshot('-mobile-samples')
                page.set_viewport_size({'width':1440,'height':1100})
                check_culture_view(page)
                check_unnamed_stability(page, base, project['id'], scratch)
                check_read_stability(page, base, project['id'], scratch)
                check_comma_doses(page, base, project['id'])
                check_comma_times(page, base, project['id'])
                assert not errors, errors
                browser.close()
                print('Browser passed: stability figures from the plate pattern or per well when it is unclear, cultures linked to their wells on the plate, one message per failed gene, cultures beside their controls, failed-save recovery, suggested controls, matched doses, doses and time points with a comma read or asked about, a control at another dose with its warning, missing-Ct warning, saved setup after reload, explicit review/calculation and responsive layout.')
        finally:
            server.terminate()
            server.wait(timeout=15)


if __name__ == '__main__':
    main()
