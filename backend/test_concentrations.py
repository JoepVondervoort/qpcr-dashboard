"""Dose-matched normalization and inference, including the colleague's optional workbook."""
import copy
import csv
import io
import json
from pathlib import Path
from statistics import mean

import pytest
from scipy import stats

from backend.qpcr_engine import import_qpcr_file, summarize_results
from backend.qpcr_engine.concentrations import infer_concentration, requires_concentration_review, with_concentration
from backend.qpcr_engine.outdated import mark_for_review, requires_review
from backend.qpcr_engine.review import instances
from backend.qpcr_engine.sample_metadata import analysis_group, infer_sample_metadata
from backend.qpcr_engine.statistics import holm


@pytest.mark.parametrize("label,value", [
    ("LNP1_SCN1A_50nM.2", 50), ("Scrambled 150 nM", 150), ("Drug_0.05uM.1", 50),
    ("Drug 0.05 µM", 50), ("Drug 5e-2 μM", 50), ("Drug 150pM", .15),
    ("Drug 0nM", 0), ("Drug 0.1mM", 100000), ("Drug_50_1", None),
    ("NM_12345", None), ("Drug 50nM and 150nM", None), ("Drug -50nM", None),
])
def test_only_explicit_unambiguous_molar_doses_are_inferred(label, value):
    assert infer_concentration(label) == value


def dose_records():
    rows = []
    for dose, controls, treatment in [(50, [2, 4], [1, 2]), (150, [8, 10], [7, 8]), (200, [13, 15], [15, 16])]:
        for condition, deltas in [("Scrambled", controls), ("SCN1A", treatment)]:
            for replicate, delta in enumerate(deltas, 1):
                for assay, ct in [("REF", 20), ("SCN1A", 20 + delta)]:
                    rows.append(dict(sample=f"{condition}_{dose}nM.{replicate}", assay=assay, ct=ct, status="detected"))
    return rows


def calculate(rows=None, **changes):
    rows = rows if rows is not None else dose_records()
    samples = sorted({row['sample'] for row in rows})
    settings = dict(target_assay="SCN1A", reference_assays=["REF"],
                    baseline_samples=[s for s in samples if s.startswith('Scrambled')],
                    sample_groups={s: s.rsplit('.', 1)[0] for s in samples})
    settings.update(changes)
    return summarize_results(rows, **settings)


def test_each_dose_uses_its_own_control_mean_and_preserves_biological_replicates():
    result = calculate()
    assert result['baseline_matching'] == 'concentration'
    assert result['baseline_delta_ct'] is None  # There is no meaningful pooled mean.
    assert [g['baseline_delta_ct'] for g in result['baseline_groups']] == [3, 9, 14]
    expected = {50: [4, 2], 150: [4, 2], 200: [.5, .25]}
    for dose, folds in expected.items():
        rows = [r for r in result['samples'] if r['sample'].startswith('SCN1A') and r['concentration_nm'] == dose]
        assert [r['fold_change'] for r in rows] == folds
        for row in rows:
            assert row['baseline_samples'] == [f'Scrambled_{dose}nM.1', f'Scrambled_{dose}nM.2']
    assert len(result['statistics']['groups']) == 6
    assert all(group['n'] == 2 for group in result['statistics']['groups'])


def test_changing_other_dose_controls_cannot_change_50nm_results():
    first = calculate()
    changed = copy.deepcopy(dose_records())
    for row in changed:
        if row['sample'].startswith('Scrambled_150') and row['assay'] == 'SCN1A':
            row['ct'] += 10
    second = calculate(changed)
    select = lambda result: [r for r in result['samples'] if r['concentration_nm'] == 50]
    assert select(first) == select(second)


def test_welch_uses_two_matching_controls_and_holm_covers_all_doses():
    result = calculate(statistics_method='welch')
    contrasts = result['statistics']['comparisons']
    assert len(contrasts) == 3
    assert all(c['control_n'] == 2 and c['n'] == 2 for c in contrasts)
    expected = {50: ([1, 2], [2, 4]), 150: ([7, 8], [8, 10]), 200: ([15, 16], [13, 15])}
    for contrast in contrasts:
        treatment, controls = expected[contrast['concentration_nm']]
        assert contrast['p_value'] == pytest.approx(stats.ttest_ind(treatment, controls, equal_var=False).pvalue)
        assert contrast['delta_ct_difference'] == pytest.approx(mean(treatment) - mean(controls))
    assert [c['adjusted_p_value'] for c in contrasts] == pytest.approx(holm([c['p_value'] for c in contrasts]))
    assert result['statistics']['control_normality']['status'] == 'not_assessable'


def test_shortened_condition_names_cannot_pool_doses():
    result = calculate(sample_groups={r['sample']: r['sample'].split('_')[0] for r in dose_records()})
    assert {g['condition'] for g in result['statistics']['groups']} == {
        f'{condition} · {dose} nM' for condition in ['Scrambled', 'SCN1A'] for dose in [50, 150, 200]}


def test_missing_matching_control_is_an_error_not_a_fallback_to_another_dose():
    baselines = [r['sample'] for r in dose_records() if r['sample'].startswith('Scrambled') and '_150' not in r['sample']]
    with pytest.raises(ValueError, match='Select controls at 150 nM'):
        calculate(baseline_samples=baselines)


def test_missing_concentration_requires_annotation_or_exclusion():
    metadata = {r['sample']: infer_sample_metadata(r['sample']) for r in dose_records()}
    metadata['SCN1A_50nM.1']['concentration_nm'] = None
    with pytest.raises(ValueError, match='Set the concentration'):
        calculate(sample_metadata=metadata)
    assert calculate(sample_metadata=metadata, excluded_samples=['SCN1A_50nM.1'])['baseline_matching'] == 'concentration'


def test_unresolved_explicit_doses_cannot_silently_disable_matching():
    metadata = {r['sample']: {**infer_sample_metadata(r['sample']), 'concentration_nm': None} for r in dose_records()}
    with pytest.raises(ValueError, match='Set the concentration'):
        calculate(sample_metadata=metadata)


def test_one_dose_keeps_its_baseline_normality_diagnostic():
    rows = [r for r in dose_records() if '_50nM' in r['sample']]
    rows += [dict(r, sample=r['sample'].replace('.2', '.3'), ct=r['ct'] + .4) for r in rows if r['sample'] == 'Scrambled_50nM.2']
    result = calculate(rows)
    assert result['statistics']['control_normality']['status'] == 'assessed'


def test_equivalent_molar_units_share_matching_controls():
    rows = [dict(r, sample=r['sample'].replace('_50nM', '_0.05uM') if r['sample'].startswith('SCN1A') else r['sample']) for r in dose_records()]
    result = calculate(rows)
    row = next(r for r in result['samples'] if r['sample'] == 'SCN1A_0.05uM.1')
    assert row['fold_change'] == 4
    assert row['baseline_samples'] == ['Scrambled_50nM.1', 'Scrambled_50nM.2']


def test_later_detected_baseline_never_moves_another_concentration():
    samples = [('Scrambled_50nM_day0.1', None), ('Scrambled_50nM_day7.1', 4),
               ('SCN1A_50nM_day7.1', 2), ('Scrambled_150nM_day0.1', 10), ('SCN1A_150nM_day0.1', 9)]
    rows = [dict(sample=name, assay=assay, ct=None if delta is None and assay == 'T' else 20 + (delta or 0) if assay == 'T' else 20,
                 status='undetermined' if assay == 'T' and delta is None else 'detected')
            for name, delta in samples for assay in ['T', 'R']]
    result = summarize_results(rows, 'T', ['R'], baseline_samples=[samples[0][0], samples[3][0]],
                               sample_metadata={s: infer_sample_metadata(s) for s, _ in samples})
    by_name = {r['sample']: r for r in result['samples']}
    assert by_name[samples[2][0]]['fold_change'] == 4
    assert by_name[samples[4][0]]['fold_change'] == 2
    assert by_name[samples[4][0]]['result_status'] == 'complete'


def test_old_pooled_results_require_review_and_single_dose_results_do_not():
    result = calculate()
    assert not requires_concentration_review(result)
    result.pop('baseline_matching')
    assert requires_concentration_review(result)
    single = calculate([r for r in dose_records() if '_50nM' in r['sample']])
    single.pop('baseline_matching')
    assert not requires_concentration_review(single)


def test_api_keeps_doses_in_saved_results_csv_and_rebuild(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    import backend.app as api
    monkeypatch.setattr(api, 'DB_PATH', tmp_path / 'test.db')
    monkeypatch.setattr(api, 'UPLOAD_DIR', tmp_path)
    api.init_db()
    client = TestClient(api.app)
    project = client.post('/api/projects', json={'name': 'Synthetic doses'}).json()
    content = io.StringIO()
    writer = csv.writer(content)
    writer.writerow(['Well Position', 'Sample Name', 'Target Name', 'CT'])
    for i, row in enumerate(dose_records()):
        writer.writerow([f'{chr(65 + i // 24)}{i % 24 + 1}', row['sample'], row['assay'], row['ct']])
    upload = client.post(f"/api/projects/{project['id']}/upload", files={'file': ('synthetic-dose.csv', content.getvalue().encode())})
    assert upload.status_code == 200, upload.text
    path = f"/api/projects/{project['id']}/experiments/{upload.json()['id']}"
    experiment = client.get(path).json()
    assert {m['concentration_nm'] for m in experiment['sample_instances'].values()} == {50, 150, 200}
    run = experiment['parsed_summary']['runs'][0]['id']
    request = dict(target_assay='SCN1A', reference_assays=['REF'], run_id=run,
                   baseline_samples=sorted({r['sample'] for r in dose_records() if r['sample'].startswith('Scrambled')}),
                   sample_groups={r['sample']: r['sample'].split('_')[0] for r in dose_records()},
                   instance_metadata=experiment['sample_instances'])
    response = client.post(path + '/analyze', json=request)
    assert response.status_code == 200, response.text
    result = response.json()
    assert len(result['baseline_groups']) == 3
    assert {g['n'] for g in result['statistics']['groups']} == {2}
    exported = list(csv.DictReader(io.StringIO(client.get(path + '/export.csv').text)))
    assert {r['concentration_nm'] for r in exported} == {'50.0', '150.0', '200.0'}
    assert all('150nM' not in r['baseline_sample'] for r in exported if r['concentration_nm'] == '50.0')
    history = client.get(path + '/analyses').json()
    assert history[0]['result']['baseline_groups'] == result['baseline_groups']
    # A calculation made by the old shared-baseline algorithm must be flagged,
    # including when the mapping revision has not changed since that calculation.
    legacy = copy.deepcopy(result)
    legacy.pop('baseline_matching')
    legacy.pop('baseline_groups')
    legacy['method_version'] = '3.1'
    for row in legacy['samples']:
        row.pop('baseline_samples')
        row.pop('concentration_nm')
    with api.get_db() as conn:
        conn.execute('UPDATE analysis_versions SET result_json=? WHERE id=?', (api.serialize_json(legacy), result['analysis_id']))
        conn.execute('UPDATE experiments SET analysis_result=? WHERE id=?', (api.serialize_json(legacy), experiment['id']))
    assert client.get(path).json()['analysis_result']['requires_concentration_review'] is True
    assert client.get(path + '/analyses').json()[0]['result']['requires_concentration_review'] is True
    library = client.get('/api/projects').json()[0]['experiments'][0]
    assert library['library_summary']['analysis_state'] == 'needs_recalculation'
    rebuilt = client.post(path + '/rebuild')
    assert rebuilt.status_code == 200, rebuilt.text
    assert not rebuilt.json()['errors']
    after = client.get(path + '/analyses').json()[0]['result']
    assert after['baseline_groups'] == result['baseline_groups']
    assert after['sample_groups'] == result['sample_groups']
    with api.get_db() as conn:
        saved = conn.execute('SELECT result_json FROM analysis_versions WHERE id=?', (result['analysis_id'],)).fetchone()
    assert api.read_json_column(saved['result_json']) == legacy
    key, annotation = next(iter(experiment['sample_instances'].items()))
    invalid = client.patch(path + '/sample-instances', json={key: {**annotation, 'concentration_nm': -1}})
    assert invalid.status_code == 422


def test_colleague_workbook_has_three_separate_scrambled_baselines():
    path = Path(__file__).resolve().parents[1] / '2026-01-02_135305_MK25026-LNP_IMR90.xls'
    if not path.exists():
        pytest.skip('Optional private development workbook is absent.')
    parsed = import_qpcr_file(str(path))
    rows = parsed['records']
    samples = sorted({r['sample'] for r in rows if r['sample'] != 'H2O'})
    result = summarize_results(rows, 'SCN1A', ['GAPDH'], run_id=parsed['runs'][0]['id'],
                               baseline_samples=[s for s in samples if 'Scrambled' in s],
                               sample_groups={s: infer_sample_metadata(s)['condition'] for s in samples})
    assert len(result['samples']) == 12
    assert {g['concentration_nm'] for g in result['baseline_groups']} == {50, 150, 200}
    assert all(len(g['effective_baseline_samples']) == 2 for g in result['baseline_groups'])
    # One 150 nM SCN1A sample is undetermined in this workbook; it stays incomplete.
    assert all(g['n'] + g['incomplete_n'] == 2 for g in result['statistics']['groups'])
    for row in result['samples']:
        assert len(row['baseline_samples']) == 2
        assert all('Scrambled' in name and infer_concentration(name) == row['concentration_nm'] for name in row['baseline_samples'])
    assert len(instances(rows)) == 13


# One list for both languages: the interface suggests the doses that the calculation uses.
DOSE_NAMES = json.loads((Path(__file__).resolve().parents[1] / "frontend" / "tests" / "doseNames.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("label,value", DOSE_NAMES["read"])
def test_a_dose_with_a_comma_is_read_only_when_it_is_clear(label, value):
    """0,5 nM is half a nanomolar; 2,50 nM can also be number 2 at 50 nM, and is never guessed."""
    assert infer_concentration(label) == value


@pytest.mark.parametrize("label", DOSE_NAMES["unclear"])
def test_an_unclear_dose_is_asked_about_with_both_readings(label):
    metadata = infer_sample_metadata(label)
    assert infer_concentration(label) is None and "concentration_nm" not in metadata
    assert "can be read in more than one way" in metadata["name_check"]


def test_the_question_names_what_the_dose_can_be():
    assert "“2,50 nM” can be read in more than one way (2.5 nM or 50 nM)" in infer_sample_metadata("drug 2,50 nM.1")["name_check"]
    assert "“0,05 µM” can" not in infer_sample_metadata("drug 0,05 µM.1").get("name_check", "")
    assert "“2,5 µM” can be read in more than one way (2500 nM or 5000 nM)" in infer_sample_metadata("drug 2,5 µM.1")["name_check"]


@pytest.mark.parametrize("label,value,expected", DOSE_NAMES["label"])
def test_a_filled_in_dose_loses_nothing_of_the_name(label, value, expected):
    assert with_concentration(label, value) == expected
    assert with_concentration(expected, value) == expected


def group_of(name, dose):
    """The condition of a culture as the app makes it: from its name, with the dose that was filled in."""
    return analysis_group({**infer_sample_metadata(name), "concentration_nm": dose})


def test_a_name_with_a_comma_never_shares_a_condition_with_another_name_or_dose():
    names = ["drug 0,5 nM", "drug 1,50 nM", "drug 2,50 nM", "drug 2,5 nM", "drug day 0,5 nM", "drug day 0,25 nM", "drug day 0,50 nM", "p21,50 nM", "p22,50 nM"]
    given = [(name, dose) for name in names for dose in (.25, .5, 1.5, 2.5, 5, 50)]
    groups = {group_of(name, dose) for name, dose in given}
    assert len(groups) == len(given)
    assert not groups & {group_of(f"drug {dose} nM", dose) for dose in (.5, 5, 50)}


def test_correcting_a_dose_keeps_the_names_apart_and_does_not_make_them_longer():
    first = [analysis_group({**infer_sample_metadata(name), "concentration_nm": dose}) for name, dose in (("drug 1,50 nM", 1.5), ("drug 2,50 nM", 2.5))]
    assert [with_concentration(label, 50) for label in first] == ["drug 1,50 nM", "drug 2,50 nM"]


def test_a_saved_result_with_a_comma_dose_from_an_earlier_version_is_out_of_date():
    """Earlier versions read 0,5 nM as 5 nM and 2,50 nM as 50 nM without a question."""
    def saved(name, dose, version="3.6"):
        return {"method_version": version, "baseline_matching": "condition", "samples": [{"sample": f"{name}.1", "concentration_nm": dose}]}
    for name, dose in (("drug 0,5 nM", 5), ("drug 2,50 nM", 50), ("day 0,50 nM", 50), ("drug 0,5 µM", 5000)):
        assert mark_for_review(saved(name, dose)).get("requires_dose_review") is True, name
        assert requires_review(saved(name, dose))
        # Calculated again, the dose was read or filled in by the scientist.
        assert "requires_dose_review" not in mark_for_review(saved(name, dose, "3.7"))
    for name, dose in (("drug 0.5 nM", .5), ("drug, 50 nM", 50), ("drug 2,50 nM", 2.5), ("drug 0,5", None), ("drug 50 nM", 50)):
        assert "requires_dose_review" not in mark_for_review(saved(name, dose)), name
    assert calculate()["method_version"] == "3.8"
