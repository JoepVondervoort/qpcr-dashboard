"""Browser regression for shared sample names and per-condition controls, using temporary storage.

A synthetic plate like a real one: three doses of p21 with their own scrmbl, CMV with and without DOX, and one
sample name on all 12 wells of a condition. The numbers under "How was this calculated?" are compared with fold
changes that this script works out from the uploaded file itself. Build the frontend first.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
from pathlib import Path
import random
import re
import socket
from statistics import mean
import subprocess
import sys
import tempfile
import time
import urllib.request

from openpyxl import load_workbook
from playwright.sync_api import expect, sync_playwright
from scipy import stats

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


def delta_cts(path: Path, target: str) -> dict[tuple[str, int], float]:
    """The delta Ct of every culture, straight from the wells of the file, without any workbench code."""
    with path.open(newline='') as handle:
        ct = {row['Well']: float(row['CT']) for row in csv.DictReader(handle)}
    genes = list(BASE)

    def level(gene: str, i: int, culture: int) -> float:
        rows = [chr(65 + genes.index(gene) * 4 + (i // 4) * 2 + r) for r in range(2)]
        return mean(ct[f'{row}{(i % 4) * 6 + culture * 2 + c}'] for row in rows for c in (1, 2))

    return {(name, k): level(target, i, k) - mean(level(gene, i, k) for gene in ('gapdh', 'rpl32'))
            for i, name in enumerate(CONDITIONS) for k in range(3)}


def fold_changes(path: Path, target: str) -> dict[str, float]:
    """2^-ddCt per culture."""
    delta = delta_cts(path, target)
    return {f'{name}.{k + 1}': 2 ** (mean(delta[CONTROL_OF[name], j] for j in range(3)) - delta[name, k]) for name in CONTROL_OF for k in range(3)}


def check_chart(page, plate: Path, shot) -> None:
    """The chart is on the first screen, shows every culture, and each dot explains itself."""
    inspector = page.locator('.assay-inspector')
    # A first calculation opens on its fold changes, not on the raw Ct that was shown before it.
    expect(inspector.get_by_role('button', name='Expression', exact=True)).to_have_attribute('aria-pressed', 'true')
    page.get_by_label('Inspect gene', exact=True).select_option('LUC')
    page.evaluate('window.scrollTo(0,0)')
    card = inspector.locator('.figure-card').bounding_box()
    assert card['y'] + card['height'] <= page.viewport_size['height'], 'The chart must fit on the first screen.'
    chart = page.get_by_role('img', name='LUC · normalized expression', exact=True)
    expect(chart.locator('[data-culture]')).to_have_count(24)
    expect(chart.locator('[data-axis-title]')).to_contain_text('Fold change vs')
    assert chart.locator('[data-condition-n]').all_text_contents() == ['3'] * 8
    # A treatment stands beside its control, under the dose or the construct that they share.
    assert chart.locator('[data-bracket]').count() == 4, chart.locator('[data-bracket]').all_text_contents()
    # Three cultures are enough for an SD; the scientist can still hide it.
    expect(chart.locator('[data-whisker]')).to_have_count(8)

    expected = fold_changes(plate, 'LUC')
    steps = page.locator('.calculation-steps')
    for culture in ('25 nm p21.2', 'CMV + DOX.3'):
        chart.locator(f'[data-culture="{culture}"]').click()
        expect(chart.locator(f'[data-culture="{culture}"] [data-selected]')).to_have_count(1)
        expect(steps.locator('li').filter(has_text='log₂ fold change')).to_contain_text(f'{expected[culture]:#.3g}×')
        centre = 2 ** mean(math.log2(value) for name, value in expected.items() if name[:-2] == culture[:-2])
        expect(steps.locator('li').last).to_contain_text(f'{centre:#.3g}×')
        expect(page.locator('.figure-readout tr').filter(has=page.locator(f'th[title="{culture[:-2]}"]'))).to_contain_text(f'{centre:.3g}×')
    expect(page.locator('.calculation-note')).to_have_count(0)
    shot('calculation')


def whisker_reach(chart) -> list[tuple[float, float]]:
    """Per bar, how far its error bar goes above and below the end of the bar, in fold changes on the axis."""
    return chart.evaluate("""svg => {
        const bars=[...svg.querySelectorAll('rect[data-mean]')],whiskers=[...svg.querySelectorAll('[data-whisker]')]
        return whiskers.map((whisker,i)=>{
            const [low,high]=['y','height'].map(name=>Number(bars[i].getAttribute(name))),start=Number(bars[i].dataset.baselineY)
            const end=Math.abs(low-start)<1e-6?low+high:low,line=whisker.querySelector('line')
            return [end-Number(line.getAttribute('y1')),Number(line.getAttribute('y2'))-end]
        })}""")


def check_error_bars(page, shot) -> None:
    """Bars with the SD or the SEM up and down, on both axes; the choice counts everywhere and is remembered."""
    inspector = page.locator('.assay-inspector')
    chart = page.get_by_role('img', name='LUC · normalized expression', exact=True)
    choice = inspector.get_by_label('Error bars of all figures', exact=True)
    inspector.get_by_role('button', name='Bars', exact=True).click()
    expect(chart.locator('rect[data-mean]')).to_have_count(8)
    sd = whisker_reach(chart)
    assert len(sd) == 8 and all(up > 1 and math.isclose(up, down, rel_tol=1e-6) for up, down in sd), sd
    shot('bars-sd')
    choice.select_option('sem')
    sem = whisker_reach(chart)
    # Three cultures: the SEM is the SD divided by the square root of 3. The axis may change with it, so shares are compared.
    assert all(up > 1 and math.isclose(up, down, rel_tol=1e-6) for up, down in sem), sem
    assert all(math.isclose(b[0] / sem[0][0], a[0] / sd[0][0], rel_tol=1e-6) for a, b in zip(sd, sem)) and sem[0][0] < sd[0][0]
    expect(page.locator('.figure-readout header')).to_contain_text('×/÷ SEM')
    expect(page.locator('.calculation-steps li').last).to_contain_text('SEM = SD ÷ √n')
    expect(inspector.locator('.compact-figure-key')).to_contain_text('whiskers ×/÷ SEM')

    options = page.locator('summary').filter(has_text='View options')
    options.click()
    page.get_by_label('Dashboard expression axis', exact=True).select_option('linear')
    page.get_by_role('button', name='Close view options', exact=True).click()
    expect(chart).to_have_attribute('data-y-scale', 'linear')
    # On a linear axis bars stand on 0, so the control is a bar of 1x as well.
    bars = chart.locator('rect[data-mean]')
    axis = chart.evaluate("svg => Number([...svg.querySelectorAll('rect[data-mean]')][0].dataset.baselineY)")
    assert all(math.isclose(float(bar.get_attribute('y')) + float(bar.get_attribute('height')), axis, abs_tol=1e-6) for bar in bars.all())
    shot('bars-sem-linear')
    choice.select_option('sd')
    shot('bars-sd-linear')
    page.reload()
    page.get_by_role('button', name=re.compile('^shared-names')).first.click()
    page.get_by_label('Inspect gene', exact=True).select_option('LUC')
    expect(inspector.get_by_role('button', name='Bars', exact=True)).to_have_attribute('aria-pressed', 'true')
    choice.select_option('none')
    expect(chart.locator('[data-whisker]')).to_have_count(0)
    choice.select_option('sd')
    options.click()
    page.get_by_label('Dashboard expression axis', exact=True).select_option('log2')
    page.get_by_role('button', name='Close view options', exact=True).click()
    inspector.get_by_role('button', name='Dots', exact=True).click()
    expect(chart.locator('[data-whisker]')).to_have_count(8)


def svg_width(page, button) -> str:
    with page.expect_download() as waiting:
        button.click()
    markup = Path(waiting.value.path()).read_text()
    assert 'Exported view' not in markup and 'n = 3 per time point' not in markup
    return markup.split('width="', 1)[1].split('"', 1)[0]


def check_publication(page, shot) -> None:
    """Error bars are a choice, the legend can be copied, and a journal style exports at that journal's width."""
    card = page.locator('.assay-inspector .figure-card')
    card.get_by_role('button', name='Settings for LUC expression', exact=True).click()
    page.get_by_role('button', name='Style & colors', exact=True).click()
    page.get_by_label('Error bars', exact=True).select_option('none')
    expect(card.locator('svg').first.locator('[data-whisker]')).to_have_count(0)
    page.get_by_role('button', name='Cancel preview', exact=True).click()
    expect(card.locator('svg').first.locator('[data-whisker]')).to_have_count(8)

    card.locator('.figure-export-menu > summary').click()
    card.get_by_role('button', name=re.compile('^Copy legend text')).click()
    legend = page.evaluate('navigator.clipboard.readText()')
    assert legend.startswith('LUC') and 'cultures' in legend and 'gapdh' in legend, legend
    page.keyboard.press('Escape')

    options = page.locator('summary').filter(has_text='View options')
    close = page.get_by_role('button', name='Close view options', exact=True)
    options.click()
    page.get_by_label('Figure style', exact=True).select_option('science')
    page.get_by_label('Publication width', exact=True).select_option('single')
    expect(page.locator('.figure-options')).to_contain_text('check the author guide')
    shot('figure-options')
    close.click()
    download = card.get_by_role('button', name='Download LUC expression SVG', exact=True)
    if not download.is_visible():
        card.locator('.figure-export-menu > summary').click()
    assert svg_width(page, download) == '57mm'
    options.click()
    page.get_by_label('Figure style', exact=True).select_option('screen')
    close.click()


def adjusted_p(path: Path, paired: bool) -> dict[tuple[str, str], float]:
    """Holm-adjusted p-values of both target genes together, with SciPy on the wells of the file."""
    raw = {}
    for gene in ('CDKN1A', 'LUC'):
        delta = delta_cts(path, gene)
        for condition, control in CONTROL_OF.items():
            own, other = ([delta[name, k] for k in range(3)] for name in (condition, control))
            raw[gene, condition] = float((stats.ttest_rel(own, other) if paired else stats.ttest_ind(own, other, equal_var=False)).pvalue)
    ordered, highest, adjusted = sorted(raw, key=raw.__getitem__), 0.0, {}
    for rank, key in enumerate(ordered):
        highest = max(highest, (len(ordered) - rank) * raw[key])
        adjusted[key] = min(1.0, highest)
    return adjusted


def shown_p(chart) -> dict[str, float]:
    return {mark.get_attribute('data-comparison'): float(mark.get_attribute('data-significance-p')) for mark in chart.locator('[data-significance-p]').all()}


def assert_p(chart, gene: str, plate: Path, paired: bool) -> None:
    expected, shown = adjusted_p(plate, paired), shown_p(chart)
    assert set(shown) == set(CONTROL_OF), shown
    for condition, p in shown.items():
        assert math.isclose(p, expected[gene, condition], rel_tol=1e-6), (gene, condition, p, expected[gene, condition])


def check_marks(page, plate: Path, shot) -> None:
    """Exact p-values, stars or neither; no mark lies over another one."""
    inspector, chart = page.locator('.assay-inspector'), page.get_by_role('img', name='LUC · normalized expression', exact=True)
    marks, choice = chart.locator('[data-significance-p]'), inspector.get_by_label('P-values in all figures', exact=True)
    expect(marks).to_have_count(4)
    assert_p(chart, 'LUC', plate, paired=False)
    assert all(re.fullmatch(r'(p = )?0\.\d+|(p )?< ?0\.001', text.split('against')[0].replace(name, '').strip()) for name, text in
               ((m.get_attribute('data-comparison'), m.evaluate('node=>[...node.childNodes].filter(n=>n.nodeName!=="title").map(n=>n.textContent).join("")')) for m in marks.all()))
    boxes = sorted((m.bounding_box() for m in marks.all()), key=lambda box: box['x'])
    assert all(a['x'] + a['width'] <= b['x'] for a, b in zip(boxes, boxes[1:])), boxes
    # The tools stay inside the figure and leave the gene name free.
    card, gene, tools = (inspector.locator(part).first.bounding_box() for part in ('.figure-card', '.figure-identity', '.figure-actions'))
    assert tools['x'] >= card['x'] and tools['x'] + tools['width'] <= card['x'] + card['width'] + 1, (card, tools)
    assert tools['y'] >= gene['y'] + gene['height'] or tools['x'] >= gene['x'] + gene['width'], (gene, tools)
    shot('p-values')
    legend = page.locator('.figure-comparisons summary')
    expect(legend).to_contain_text('Welch’s t-test: 4 of 4 comparisons')
    choice.select_option('stars')
    expect(marks.first).to_contain_text('*')
    shot('p-stars')
    choice.select_option('none')
    expect(marks).to_have_count(0)
    choice.select_option('p')
    expect(marks).to_have_count(4)


def check_other_answer(page, path: str, plate: Path, shot) -> None:
    """Replicates of one day need the paired test; another split takes the p-values away again."""
    page.get_by_role('button', name='Set up analysis', exact=True).click()
    page.get_by_role('button', name='Save and go to step 2', exact=True).click()
    question = page.get_by_role('region', name='Replicates and significance test', exact=True)
    expect(question).to_contain_text('Confirmed: Welch’s t-test')
    question.get_by_role('radio', name=re.compile('^The same day, passage or donor')).check()
    expect(question.locator('.pair-table tbody tr')).to_have_count(4)
    expect(question.locator('.pair-table')).to_contain_text('CMV + DOX.2 with CMV - DOX.2')
    # Choosing an answer is not confirming it, and the saved answer needs no second confirmation.
    question.get_by_role('radio', name=re.compile('^Nothing specific')).check()
    expect(question).to_contain_text('Confirmed: Welch’s t-test')
    question.get_by_role('radio', name=re.compile('^The same day, passage or donor')).check()
    question.get_by_role('button', name='This is correct', exact=True).click()
    expect(question).to_contain_text('Confirmed: paired t-test')
    expect(page.locator('.status-bar')).to_contain_text('Calculate again to see the p-values')
    shot('paired-question')
    page.get_by_role('button', name='Save and go to step 3', exact=True).click()
    expect(page.locator('.analysis-review-facts')).to_contain_text('Paired t-test')
    page.get_by_role('button', name='Calculate expression', exact=True).click()
    expect(page.locator('.status-bar')).to_contain_text('Expression saved', timeout=20000)
    page.get_by_label('Inspect gene', exact=True).select_option('LUC')
    chart = page.get_by_role('img', name='LUC · normalized expression', exact=True)
    expect(chart.locator('[data-significance-p]').first).to_be_visible()
    assert_p(chart, 'LUC', plate, paired=True)
    page.get_by_role('button', name='Statistics', exact=True).first.click()
    expect(page.locator('.statistics-results')).to_contain_text('with CMV - DOX.2')
    shot('statistics')

    page.get_by_role('button', name='Plate & samples', exact=True).click()
    splits = page.locator('.replicate-splits')
    splits.get_by_text('Check or change the wells of each culture').click()
    wells = splits.get_by_label('qPCR wells per culture for CMV - DOX')
    wells.select_option('2')
    expect(splits).to_contain_text('6 cultures × 2 qPCR wells')
    assert all(c['p_value'] is None for c in page.request.get(path).json()['analysis_result']['statistics']['comparisons'])
    page.get_by_role('button', name='Overview', exact=True).click()
    expect(chart.locator('[data-significance-p]')).to_have_count(0)
    page.get_by_role('button', name='Plate & samples', exact=True).click()
    splits.get_by_text('Check or change the wells of each culture').click()
    wells.select_option('4')
    expect(splits).not_to_contain_text('6 cultures × 2 qPCR wells')


def check_excel(page, plate: Path, scratch: Path) -> None:
    """The downloaded file holds the same fold changes for every gene, stored beside their formulas."""
    def fold_column(button, name: str) -> dict[tuple[str, str], float]:
        with page.expect_download() as waiting:
            button.click()
        assert waiting.value.suggested_filename.startswith('shared-names - results'), waiting.value.suggested_filename
        file = scratch / name
        waiting.value.save_as(file)
        header, *rows = load_workbook(file, data_only=True)['Replicates'].iter_rows(values_only=True)
        assert str(load_workbook(file)['Replicates'].cell(2, header.index('Fold change') + 1).value).startswith('=')
        found = [dict(zip(header, row)) for row in rows]
        return {(row['Gene'], row['Culture']): row['Fold change'] for row in found}

    current = fold_column(page.get_by_role('button', name='Download Excel', exact=True), 'current.xlsx')
    assert len(current) == 2 * len(CONDITIONS) * 3, len(current)
    for gene in ('CDKN1A', 'LUC'):
        for culture, value in fold_changes(plate, gene).items():
            assert math.isclose(current[gene, culture], value, rel_tol=1e-9), (gene, culture, current[gene, culture], value)
    page.get_by_role('button', name='History', exact=True).click()
    assert fold_column(page.locator('.history-table').get_by_role('button', name='Excel'), 'history.xlsx') == current


def assert_on_axis(dots: dict[str, float], expected: dict[str, float]) -> None:
    """The heights of the dots follow the expected Ct values: the outer two set the scale, all others must agree with it."""
    assert set(dots) == set(expected), (len(dots), len(expected))
    low, high = min(expected, key=expected.__getitem__), max(expected, key=expected.__getitem__)
    cycles = (expected[high] - expected[low]) / (dots[high] - dots[low])
    for name, y in dots.items():
        assert math.isclose(expected[low] + (y - dots[low]) * cycles, expected[name], abs_tol=1e-6), (name, expected[name])


def check_ct_dots(page, plate: Path, shot) -> None:
    """A Ct figure says what one dot is, and shows culture means, single qPCR wells or both, straight from the file."""
    with plate.open(newline='') as handle:
        rows = [row for row in csv.DictReader(handle) if row['Target Name'] == 'LUC']
    wells = {row['Well']: float(row['CT']) for row in rows}
    # Four neighbouring wells are one culture, three cultures side by side.
    cultures = {}
    for row in rows:
        cultures.setdefault(f"{row['Sample Name']}.{(int(row['Well'][1:]) - 1) % 6 // 2 + 1}", []).append(float(row['CT']))
    means = {name: mean(values) for name, values in cultures.items()}
    page.get_by_role('button', name='Raw Ct', exact=True).click()
    choice, header = page.get_by_role('group', name='What the dots of Ct figures show'), page.locator('.figure-grid-header .grid-dots')
    chart = page.get_by_role('img', name='LUC · raw Ct values', exact=True)
    heights = """(nodes,key)=>nodes.map(node=>[key==='well'?node.querySelector('title').textContent.match(/qPCR well (\\w+)/)[1]:node.dataset.culture,
        Number((key==='well'?node:node.querySelector('circle')).getAttribute('cy'))])"""
    culture_dots, well_dots = chart.locator('[data-culture]'), chart.locator('[data-qpcr-well="true"]')
    # The choice between bars and dots is about fold changes only.
    expect(page.get_by_role('button', name='Bars', exact=True)).to_have_count(0)
    expect(choice.get_by_role('button', name='Culture means', exact=True)).to_have_attribute('aria-pressed', 'true')
    expect(header).to_contain_text('Each dot is one cell culture: the mean Ct of its 4 qPCR wells.')
    expect(chart.locator('[data-axis-title]')).to_have_text('Mean Ct per culture')
    expect(chart.locator('[data-qpcr-well]')).to_have_count(0)
    assert_on_axis(dict(culture_dots.evaluate_all(heights, 'culture')), means)
    line = chart.locator('[data-mean-line]').evaluate_all('lines=>lines.map(line=>line.getAttribute("y1"))')
    shot('ct-cultures')

    choice.get_by_role('button', name='qPCR wells', exact=True).click()
    expect(header).to_contain_text('Each dot is one qPCR well, 4 per cell culture. Line: mean of the cultures ± SD (from 3 cultures). n counts cultures, not wells.')
    expect(chart.locator('[data-axis-title]')).to_have_text('Ct per qPCR well')
    expect(culture_dots).to_have_count(0)
    assert_on_axis(dict(well_dots.evaluate_all(heights, 'well')), wells)
    # The mean and n are about cultures, whatever the dots show.
    assert chart.locator('[data-mean-line]').evaluate_all('lines=>lines.map(line=>line.getAttribute("y1"))') == line
    assert chart.locator('[data-condition-n]').all_text_contents() == ['3'] * 8
    shot('ct-wells')

    choice.get_by_role('button', name='Both', exact=True).click()
    expect(header).to_contain_text('Each large dot is one cell culture: the mean Ct of its 4 qPCR wells. Each small dot is one of those wells.')
    expect(culture_dots).to_have_count(24)
    expect(chart.locator('[data-qpcr-well="small"]')).to_have_count(96)
    shot('ct-both')

    # The choice holds for every Ct figure, and each of them says it.
    choice.get_by_role('button', name='qPCR wells', exact=True).click()
    page.get_by_role('button', name='Overview', exact=True).click()
    page.get_by_role('button', name='Target Ct', exact=True).click()
    inspector = page.locator('.assay-inspector')
    expect(inspector.locator('.compact-figure-key')).to_contain_text('Each dot is one qPCR well, 4 per cell culture · line: mean ± SD of the cultures')
    expect(inspector.locator('.figure-legend-text')).to_contain_text('Each dot is one qPCR well (technical replicate), 4 per culture.')
    shot('target-ct-wells')
    page.get_by_role('button', name='Reference Ct', exact=True).click()
    expect(inspector.locator('.compact-figure-key').first).to_contain_text('Each dot is one qPCR well')
    page.get_by_role('group', name='What the dots of Ct figures show').get_by_role('button', name='Culture means', exact=True).click()
    expect(inspector.locator('.compact-figure-key').first).to_contain_text('Each dot is one cell culture: the mean Ct of its 4 qPCR wells')
    shot('reference-ct')
    page.get_by_role('button', name='Expression', exact=True).first.click()
    expect(inspector.locator('.compact-figure-key')).to_contain_text('Each dot is the fold change of one cell culture')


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


def import_plate(page, base: str, plate: Path) -> str:
    page.goto(base)
    page.get_by_role('button', name='Upload your first results', exact=True).click()
    page.get_by_label('File', exact=True).set_input_files(plate)
    page.get_by_role('button', name='Create project and import', exact=True).click()
    expect(page.locator('.status-bar')).to_contain_text('Imported', timeout=20000)
    project = page.request.get(base + '/api/projects').json()[0]
    return f"{base}/api/projects/{project['id']}/experiments/{project['experiments'][0]['id']}"


def check_split(page, shot) -> None:
    """The assumption is stated, with one click to correct one condition and one to undo everything."""
    notice = page.locator('.replicate-splits')
    expect(notice).to_contain_text('3 cultures × 4 qPCR wells: is this right?')
    shot('split-notice')
    notice.get_by_text('Check or change the wells of each culture').click()
    notice.get_by_label('qPCR wells per culture for CMV - DOX').select_option('2')
    expect(notice).to_contain_text('6 cultures × 2 qPCR wells')
    notice.get_by_role('button', name='Undo the split').click()
    expect(page.get_by_role('heading', name='Are these wells separate cultures?')).to_be_visible()
    page.get_by_role('button', name='Split into cultures').click()
    expect(notice).to_contain_text('3 cultures × 4 qPCR wells: is this right?')


def check_calculation(page, path: str, shot) -> dict:
    """No dose is needed for CMV, and every p21 dose already has its own scrmbl."""
    page.get_by_role('button', name='Set up analysis', exact=True).click()
    page.get_by_role('button', name='Save and go to step 2', exact=True).click()
    expect(page.get_by_role('heading', name='Choose what to compare', exact=True)).to_be_visible()
    for condition, control in CONTROL_OF.items():
        assert control in page.get_by_label(f'Compare {condition} with', exact=True).locator('option:checked').inner_text()
    shot('comparisons')
    page.get_by_role('button', name='Save and go to step 3', exact=True).click()
    expect(page.get_by_role('heading', name='Review your analysis', exact=True)).to_be_visible()
    shot('review')
    page.get_by_role('button', name='Calculate expression', exact=True).click()
    expect(page.locator('.status-bar')).to_contain_text('Expression saved', timeout=20000)
    result = page.request.get(path).json()['analysis_result']
    assert {c['condition']: sorted({s[:-2] for s in c['baseline_samples']}) for c in result['statistics']['comparisons']} == {k: [v] for k, v in CONTROL_OF.items()}
    assert all(c['n'] == 3 and c['control_n'] == 3 for c in result['statistics']['comparisons'])
    assert not result['comparison_warnings']
    expect(page.locator('.overview-heatmap')).to_contain_text('CDKN1A')
    assert 'out of date' not in page.locator('.main-panel').inner_text().lower()
    shot('overview')
    return result


def check_confirmation(page, path: str, plate: Path, result: dict, shot) -> None:
    """Above the results the open question is one line, and it can be answered there. Confirming keeps the result up to date."""
    banner = page.locator('.review-banner')
    expect(banner).to_contain_text('3 cultures × 4 qPCR wells')
    banner.get_by_role('button', name='Check', exact=True).click()
    expect(banner.locator('[data-check="replicates"] .split-table tbody tr')).to_have_count(8)
    question = banner.get_by_role('group', name=re.compile('^What does replicate 1'))
    expect(question.get_by_role('radio', name=re.compile('^Nothing specific'))).to_be_checked()
    expect(question).to_contain_text('3 cultures per condition')
    # Until then there are fold changes, and the reason why there is no p-value.
    expect(page.locator('.assay-inspector [data-significance-p]')).to_have_count(0)
    expect(page.locator('[data-no-p-value]')).to_contain_text('No p-values yet')
    assert all(c['status'] == 'waiting' and c['p_value'] is None for c in result['statistics']['comparisons'])
    shot('checks')
    banner.get_by_role('button', name='This is correct', exact=True).click()
    expect(banner).not_to_contain_text('3 cultures × 4 qPCR wells')
    check_marks(page, plate, shot)
    page.get_by_role('button', name='Plate & samples', exact=True).click()
    expect(page.locator('.check-map .check-cell')).to_have_count(384)  # the file does not state its plate size
    expect(page.locator('.replicate-splits')).to_contain_text('Replicates confirmed')
    assert page.request.get(path).json()['context_revision'] == result['context_revision']


def check_all_genes(page, shot) -> None:
    page.get_by_role('button', name='All genes', exact=True).click()
    # Every gene panel opens its calculation from the keyboard, and closes it again.
    explain = page.get_by_role('button', name='How was CDKN1A calculated?', exact=True)
    explain.focus()
    page.keyboard.press('Enter')
    expect(page.locator('.calculation-card')).to_contain_text('Average the qPCR wells of this culture')
    page.keyboard.press('Enter')
    expect(page.locator('.calculation-card')).to_have_count(0)
    # Eight conditions with their p-values fit in one panel.
    assert page.locator('.gene-panel-grid .plot-viewport').evaluate_all('views=>views.every(view=>view.scrollWidth<=view.clientWidth)')
    shot('all-genes')


def check_phone(page, shot) -> None:
    page.set_viewport_size({'width': 390, 'height': 844})
    for view in ('All genes', 'Overview', 'Plate & samples', 'Statistics', 'History'):
        page.get_by_role('button', name=view, exact=True).click()
        page.wait_for_timeout(200)
        assert page.evaluate('document.documentElement.scrollWidth') <= 391, f'{view} is wider than a phone.'
    page.get_by_role('button', name='Overview', exact=True).click()
    export = page.locator('.assay-inspector .figure-export-menu')
    export.locator('summary').click()
    assert export.locator('.figure-downloads').bounding_box()['x'] >= 0, 'The export menu leaves the phone screen.'
    export.locator('summary').click()
    page.get_by_role('button', name='Set up analysis', exact=True).click()
    expect(page.locator('.check-samples-table tbody tr')).to_have_count(24)
    assert page.evaluate('document.documentElement.scrollWidth') <= 391, 'Check samples is wider than a phone.'
    page.get_by_role('button', name='Save and go to step 2', exact=True).click()
    expect(page.get_by_role('region', name='Replicates and significance test', exact=True)).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth') <= 391, 'Choose comparisons is wider than a phone.'
    shot('phone-question')


def check(page, base: str, plate: Path, scratch: Path, shots: Path | None) -> None:
    def shot(name: str) -> None:
        if shots:
            page.wait_for_timeout(300)
            page.screenshot(path=str(shots / f'{name}.png'), full_page=True)

    path = import_plate(page, base, plate)
    check_split(page, shot)
    result = check_calculation(page, path, shot)
    check_chart(page, plate, shot)
    check_error_bars(page, shot)
    check_publication(page, shot)
    check_confirmation(page, path, plate, result, shot)
    check_all_genes(page, shot)
    check_ct_dots(page, plate, shot)
    check_excel(page, plate, scratch)
    shot('history')
    check_other_answer(page, path, plate, shot)
    check_phone(page, shot)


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
                context = browser.new_context(viewport={'width': 1440, 'height': 1000}, permissions=['clipboard-read', 'clipboard-write'])
                page = context.new_page()
                errors: list[str] = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                check(page, base, plate, scratch, args.screenshots)
                assert not errors, json.dumps(errors)
                browser.close()
            print('Browser passed: replicate split on import, changed, undone and confirmed; own control per condition without a dose; p-values after one confirmation, equal to SciPy for both tests, as numbers or stars, and gone after another split; n = 3 cultures; every culture a dot; SD and SEM up and down on bars, a legend to copy and a journal width; Ct dots as culture means, qPCR wells or both, equal to the file and named beside the figure; the calculation shown and the Excel download equal the file; 390 px wide.')
        finally:
            server.terminate()
            server.wait(timeout=15)


if __name__ == '__main__':
    main()
