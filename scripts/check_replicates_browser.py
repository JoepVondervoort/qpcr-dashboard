"""Browser regression for shared sample names and per-condition controls, using temporary storage.

A synthetic plate like a real one: three doses of p21 with their own scrmbl, CMV with and without DOX, and one
sample name on all 12 wells of a condition. Build the frontend first.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
from pathlib import Path
import random
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CONTROL_OF = {'25 nm p21': '25nm scrmbl', '50 nM p21': '50 nM scrmbl', '75 nM p21': '75 nM scrmbl', 'CMV + DOX': 'CMV - DOX'}
CONDITIONS = [name for pair in CONTROL_OF.items() for name in pair]
EFFECT = {'25 nm p21': -4, '50 nM p21': -3.6, '75 nM p21': -4.2, 'CMV + DOX': -3}
BASE = {'CDKN1A': 27, 'gapdh': 18, 'LUC': 25, 'rpl32': 16}


def synthetic_plate(path: Path) -> None:
    numbers = random.Random(1)
    with path.open('w', newline='') as handle:
        sheet = csv.writer(handle)
        sheet.writerow(['Well', 'Sample Name', 'Target Name', 'CT'])
        for g, (gene, base) in enumerate(BASE.items()):
            for i, condition in enumerate(CONDITIONS):
                for culture in range(3):
                    level = base + (culture - 1) * .4 + numbers.gauss(0, .2) + (EFFECT.get(condition, 0) if gene in ('CDKN1A', 'LUC') else 0)
                    for r in range(2):
                        for c in range(2):
                            well = f'{chr(65 + g * 4 + (i // 4) * 2 + r)}{(i % 4) * 6 + culture * 2 + c + 1}'
                            sheet.writerow([well, condition, gene, round(level + numbers.gauss(0, .06), 2)])


def start_server(scratch: Path) -> tuple[subprocess.Popen, str]:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    base, log = f'http://127.0.0.1:{port}', scratch / 'server.log'
    with log.open('w') as output:
        server = subprocess.Popen([sys.executable, '-m', 'backend', '--no-browser', '--port', str(port), '--data-dir', str(scratch / 'store')],
                                  cwd=ROOT, stdout=output, stderr=subprocess.STDOUT)
    http = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline = time.monotonic() + 30
    while True:
        if server.poll() is not None or time.monotonic() > deadline:
            server.terminate()
            raise RuntimeError(log.read_text())
        try:
            http.open(base + '/api/health', timeout=1).close()
            return server, base
        except OSError:
            time.sleep(.1)


def check(page, base: str, plate: Path, shots: Path | None) -> None:
    def shot(name: str) -> None:
        if shots:
            page.wait_for_timeout(300)
            page.screenshot(path=str(shots / f'{name}.png'), full_page=True)

    page.goto(base)
    page.get_by_role('button', name='Upload your first results', exact=True).click()
    page.get_by_label('File', exact=True).set_input_files(plate)
    page.get_by_role('button', name='Create project and import', exact=True).click()
    expect(page.locator('.status-bar')).to_contain_text('Imported', timeout=20000)
    project = page.request.get(base + '/api/projects').json()[0]
    path = f"{base}/api/projects/{project['id']}/experiments/{project['experiments'][0]['id']}"

    # The assumption is stated, with one click to correct one condition and one to undo everything.
    notice = page.locator('.replicate-splits')
    expect(notice).to_contain_text('3 cultures × 4 qPCR wells: is this right?')
    shot('split-notice')
    notice.get_by_text('Change the replicates').click()
    notice.get_by_label('qPCR wells per culture for CMV - DOX').select_option('2')
    expect(notice).to_contain_text('6 cultures × 2 qPCR wells')
    notice.get_by_role('button', name='Undo the split').click()
    expect(page.get_by_role('heading', name='Are these wells separate cultures?')).to_be_visible()
    page.get_by_role('button', name='Split into cultures').click()
    expect(notice).to_contain_text('3 cultures × 4 qPCR wells: is this right?')

    # No dose is needed for CMV, and every p21 dose already has its own scrmbl.
    page.get_by_role('button', name='Set up analysis', exact=True).click()
    page.get_by_role('button', name='Save and continue', exact=True).click()
    expect(page.get_by_role('heading', name='Choose what to compare', exact=True)).to_be_visible()
    for condition, control in CONTROL_OF.items():
        assert control in page.get_by_label(f'Compare {condition} with', exact=True).locator('option:checked').inner_text()
    shot('comparisons')
    page.get_by_role('button', name='Save and continue', exact=True).click()
    expect(page.get_by_role('heading', name='Review your analysis', exact=True)).to_be_visible()
    shot('review')
    page.get_by_role('button', name='Calculate expression', exact=True).click()
    expect(page.locator('.status-bar')).to_contain_text('Expression saved', timeout=20000)
    result = page.request.get(path).json()['analysis_result']
    assert {c['condition']: sorted({s[:-2] for s in c['baseline_samples']}) for c in result['statistics']['comparisons']} == {k: [v] for k, v in CONTROL_OF.items()}
    assert all(c['n'] == 3 and c['control_n'] == 3 for c in result['statistics']['comparisons'])
    assert not result['comparison_warnings']
    expect(page.locator('.heatmap, .overview-matrix').first).to_contain_text('CDKN1A')
    assert 'out of date' not in page.locator('.main-panel').inner_text().lower()
    shot('overview')

    # Confirming keeps the saved result up to date.
    notice.get_by_role('button', name='This is correct').click()
    expect(notice).to_contain_text('Replicates confirmed')
    assert page.request.get(path).json()['context_revision'] == result['context_revision']
    page.get_by_role('button', name='All genes', exact=True).click()
    shot('all-genes')
    page.set_viewport_size({'width': 390, 'height': 844})
    assert page.evaluate('document.body.scrollWidth') <= 391


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--screenshots', type=Path, help='Folder for full-page screenshots.')
    args = parser.parse_args()
    assert (ROOT / 'frontend' / 'dist' / 'index.html').exists(), 'Run npm --prefix frontend run build first.'
    with tempfile.TemporaryDirectory(prefix='qpcr-replicates-browser-') as temporary:
        scratch = Path(temporary)
        plate = scratch / 'shared-names.csv'
        synthetic_plate(plate)
        server, base = start_server(scratch)
        try:
            with sync_playwright() as playwright:
                chromium = os.environ.get('QPCR_TEST_CHROMIUM')
                browser = playwright.chromium.launch(headless=True, **({'executable_path': chromium} if chromium else {}))
                page = browser.new_page(viewport={'width': 1440, 'height': 1000})
                errors: list[str] = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                check(page, base, plate, args.screenshots)
                assert not errors, json.dumps(errors)
                browser.close()
            print('Browser passed: replicate split on import, changed, undone and confirmed; own control per condition without a dose; n = 3 cultures.')
        finally:
            server.terminate()
            server.wait(timeout=15)


if __name__ == '__main__':
    main()
