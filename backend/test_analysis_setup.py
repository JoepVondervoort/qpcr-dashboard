"""Saving the guided setup never silently calculates or changes existing results."""
import csv
import io

import pytest
from fastapi.testclient import TestClient

import backend.app as api
from backend.test_concentrations import dose_records


@pytest.fixture
def setup_workspace(tmp_path, monkeypatch):
    monkeypatch.setattr(api, 'DB_PATH', tmp_path / 'test.db')
    monkeypatch.setattr(api, 'UPLOAD_DIR', tmp_path)
    api.init_db()
    client = TestClient(api.app)
    project = client.post('/api/projects', json={'name': 'Guided setup'}).json()
    content = io.StringIO()
    writer = csv.writer(content)
    writer.writerow(['Well Position', 'Sample Name', 'Target Name', 'CT'])
    for i, row in enumerate(dose_records()):
        writer.writerow([f'{chr(65+i//24)}{i%24+1}', row['sample'], row['assay'], row['ct']])
    uploaded = client.post(f"/api/projects/{project['id']}/upload", files={'file': ('synthetic.csv', content.getvalue().encode())})
    assert uploaded.status_code == 200, uploaded.text
    path = f"/api/projects/{project['id']}/experiments/{uploaded.json()['id']}"
    experiment = client.get(path).json()
    request = dict(target_assay='SCN1A', reference_assays=['REF'], run_id=experiment['parsed_summary']['runs'][0]['id'],
                   baseline_samples=sorted({r['sample'] for r in dose_records() if r['sample'].startswith('Scrambled')}),
                   sample_groups={r['sample']: r['sample'].split('_')[0] for r in dose_records()},
                   analyse_all=True, context_revision=experiment['context_revision'])
    return client, path, experiment, request


def test_save_and_continue_persists_choices_without_calculating(setup_workspace):
    client, path, before, request = setup_workspace
    response = client.put(path + '/analysis-setup', json=request)
    assert response.status_code == 200, response.text
    draft = response.json()['analysis_setup_drafts'][request['run_id']]
    assert draft['baselineSamples'] == request['baseline_samples']
    assert draft['analysisConfig']['referenceAssays'] == ['REF']
    assert draft['analyseAll'] is True
    reloaded = client.get(path).json()
    assert reloaded['analysis_setup_drafts'][request['run_id']] == draft
    assert reloaded['raw_records'] == before['raw_records']
    assert reloaded['context_revision'] == before['context_revision']
    assert not reloaded['analysis_result']
    assert client.get(path + '/analyses').json() == []


def test_missing_dose_controls_cannot_be_saved(setup_workspace):
    client, path, _, request = setup_workspace
    assert client.put(path + '/analysis-setup', json=request).status_code == 200
    invalid = {**request, 'baseline_samples': [s for s in request['baseline_samples'] if '150nM' not in s]}
    response = client.put(path + '/analysis-setup', json=invalid)
    assert response.status_code == 422
    assert '150 nM' in response.text
    assert client.get(path).json()['analysis_setup_drafts'][request['run_id']]['baselineSamples'] == request['baseline_samples']


@pytest.mark.parametrize('change', [
    {'baseline_samples': []}, {'baseline_samples': ['not-a-sample']}, {'reference_assays': ['MISSING']},
    {'reference_assays': ['REF', 'REF']}, {'reference_assays': ['REF', 'SCN1A']},
    {'analyse_all': False, 'target_assay': 'REF'}, {'statistics_method': 'unsupported'},
    {'excluded_samples': ['SCN1A_50nM.1']},
])
def test_invalid_choices_are_not_saved(setup_workspace, change):
    client, path, _, request = setup_workspace
    response = client.put(path + '/analysis-setup', json={**request, **change})
    assert response.status_code == 422, response.text
    assert not client.get(path).json()['analysis_setup_drafts']


def test_inference_still_requires_saved_design_and_explicit_assumptions(setup_workspace):
    client, path, _, request = setup_workspace
    inference = {**request, 'statistics_method': 'welch'}
    assert client.put(path + '/analysis-setup', json=inference).status_code == 422
    response = client.patch(path + '/design', json={'time_origin': 'transfection', 'experimental_unit': 'independently transfected culture well', 'design_type': 'independent', 'confirmed': True})
    assert response.status_code == 200, response.text
    inference['context_revision'] = response.json()['context_revision']
    assert client.put(path + '/analysis-setup', json=inference).status_code == 422
    assert client.put(path + '/analysis-setup', json={**inference, 'assumptions_confirmed': True}).status_code == 200
    assert client.get(path + '/analyses').json() == []


def test_changed_mapping_does_not_restore_or_overwrite_a_stale_setup(setup_workspace):
    client, path, before, request = setup_workspace
    assert client.put(path + '/analysis-setup', json=request).status_code == 200
    key, annotation = next(iter(before['sample_instances'].items()))
    changed = client.patch(path + '/sample-instances', json={key: {**annotation, 'cell_line': 'Corrected cells'}})
    assert changed.status_code == 200
    response = client.put(path + '/analysis-setup', json=request)
    assert response.status_code == 409
    current = client.get(path).json()
    assert current['sample_instances'][key]['cell_line'] == 'Corrected cells'
    assert current['analysis_setup_drafts'][request['run_id']]['context_revision'] != current['context_revision']
    assert current['raw_records'] == before['raw_records']


@pytest.mark.parametrize('batch', [False, True])
def test_successful_calculation_consumes_only_its_setup_draft(setup_workspace, batch):
    client, path, _, request = setup_workspace
    assert client.put(path + '/analysis-setup', json=request).status_code == 200
    response = client.post(path + ('/analyze-batch' if batch else '/analyze'), json={**request, 'target_assays': ['SCN1A']})
    assert response.status_code == 200, response.text
    assert request['run_id'] not in client.get(path).json()['analysis_setup_drafts']
    assert len(client.get(path + '/analyses').json()) == 1


def test_failed_calculation_keeps_the_saved_setup(setup_workspace):
    client, path, _, request = setup_workspace
    assert client.put(path + '/analysis-setup', json=request).status_code == 200
    response = client.post(path + '/analyze', json={**request, 'target_assay': 'MISSING'})
    assert response.status_code == 422
    assert request['run_id'] in client.get(path).json()['analysis_setup_drafts']
    assert client.get(path + '/analyses').json() == []


@pytest.mark.parametrize('change_revision', [True, False])
def test_finishing_a_calculation_preserves_newer_metadata_and_setup(setup_workspace, change_revision):
    client, path, experiment, request = setup_workspace
    assert client.put(path + '/analysis-setup', json=request).status_code == 200
    saved = client.get(path).json()
    expected = saved['analysis_setup_drafts'][request['run_id']]
    metadata = saved['metadata']
    metadata['context_revision'] = experiment['context_revision'] + int(change_revision)
    metadata['later_note'] = 'A review saved while calculation was running'
    metadata['analysis_setup_drafts'][request['run_id']]['context_revision'] = metadata['context_revision']
    metadata['analysis_setup_drafts'][request['run_id']]['hitThreshold'] = 3
    with api.get_db() as conn:
        conn.execute('UPDATE experiments SET metadata=? WHERE id=?', (api.serialize_json(metadata), experiment['id']))
        api.clear_setup_draft(conn, experiment['id'], request['run_id'], request['context_revision'], expected)
    current = client.get(path).json()
    assert current['metadata'] == metadata


def test_discard_setup_does_not_change_results_or_mapping(setup_workspace):
    client, path, experiment, request = setup_workspace
    assert client.put(path + '/analysis-setup', json=request).status_code == 200
    discarded = client.delete(path + '/analysis-setup', params={'run_id': request['run_id']}).json()
    assert discarded['analysis_setup_drafts'] == {}
    assert discarded['context_revision'] == experiment['context_revision']
    assert discarded['raw_records'] == experiment['raw_records']
    assert client.get(path + '/analyses').json() == []
