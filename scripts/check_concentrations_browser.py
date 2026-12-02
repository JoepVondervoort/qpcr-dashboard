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
                        missing = (dose == 150 and condition == 'SCN1A' and replicate == 2 and assay == 'SCN1A') or (condition == 'Scrambled' and replicate == 2 and assay == 'RPL32')
                        sheet.append([f'{chr(65 + index // 24)}{index % 24 + 1}', f'{condition}_{dose}nM.{replicate}', assay, 'Undetermined' if missing else ct])
                        index += 1
    sheet.append(['D1', 'H2O', 'SCN1A', 'Undetermined'])
    book.save(path)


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
                def continue_setup():
                    button = page.get_by_role('button', name='Save and continue', exact=True)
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
                expect(page.locator('.grouped-samples-table tbody tr')).to_have_count(6)
                inputs = page.locator('input[aria-label^="Concentration (nM) for group"]')
                assert set(inputs.evaluate_all('(nodes)=>nodes.map(node=>node.value)')) == {'50', '150', '200'}
                expect(page.locator('.sample-details-editor')).not_to_have_attribute('open', '')
                expect(page.locator('.mapping-bulk')).to_have_count(0)
                expect(page.locator('.setup-qc-note')).to_contain_text('H2O')
                expect(page.locator('.grouped-samples-table')).to_contain_text('SCN1A: no usable Ct in 1 sample')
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
                expect(page.get_by_role('button', name='Save and continue', exact=True)).to_be_disabled()
                expect(page.locator('.setup-summary')).to_contain_text('Every selected reference gene is required in each comparison control')
                for row in page.locator('.concentration-matching tbody tr').all():
                    expect(row).to_contain_text('Comparison controls: RPL32: no usable Ct in 1 control')
                    assert 'Controls matched' not in row.inner_text()
                screenshot('-blocked-references')
                chosen_references = ['GAPDH', 'c1orf43'] if args.workbook else ['GAPDH']
                for gene in {r['assay'] for r in detail['raw_records']}:
                    page.get_by_label(f'Use {gene} as reference', exact=True).set_checked(gene in chosen_references)
                every_gene = page.get_by_label('Calculate every non-reference gene', exact=True)
                if every_gene.is_visible():
                    every_gene.uncheck()
                    page.get_by_label('Target assay', exact=True).select_option('SCN1A')
                expect(page.locator('.concentration-matching tbody tr')).to_have_count(3)
                assert all('2 comparison controls' in text for text in page.locator('.concentration-matching tbody tr').all_text_contents())
                expect(page.get_by_label('Statistical approach', exact=True)).not_to_be_visible()
                # Remove one dose's controls: continuing must be blocked, never pooled.
                selector.select_option('custom')
                controls150 = [name for name, metadata in [(r['sample'], detail['sample_instances'][r['sample_instance_id']]) for r in detail['raw_records']] if metadata.get('concentration_nm') == 150 and 'Scrambled' in name]
                for sample in set(controls150):
                    page.get_by_label(f'Use {sample} as baseline', exact=True).uncheck()
                expect(page.get_by_role('button', name='Save and continue', exact=True)).to_be_disabled()
                expect(page.locator('.setup-summary')).to_contain_text('Select baseline controls at 150 nM')
                choose_scrambled()
                screenshot('-comparisons')
                continue_setup()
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
                continue_setup()
                expect(page.locator('.analysis-review-facts')).to_contain_text('50 nM: 2 controls · 150 nM: 2 controls · 200 nM: 2 controls')
                screenshot('-review')
                page.set_viewport_size({'width':390,'height':844})
                assert page.evaluate('document.body.scrollWidth') <= 391
                screenshot('-mobile-review')
                page.set_viewport_size({'width':1440,'height':1100})
                page.get_by_role('button', name='Calculate expression', exact=True).click()
                expect(page.locator('.status-bar')).to_contain_text('Expression saved', timeout=20000)
                calculated = page.request.get(path).json()
                result = calculated['analysis_result']
                assert result['baseline_matching'] == 'concentration'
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
                assert not errors, errors
                browser.close()
                print('Browser passed: grouped samples, failed-save recovery, suggested controls, matched doses, missing-Ct warning, saved setup after reload, explicit review/calculation and responsive layout.')
        finally:
            server.terminate()
            server.wait(timeout=15)


if __name__ == '__main__':
    main()
