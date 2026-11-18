import json
from pathlib import Path

import pytest
from fastapi import HTTPException

from uncloud_engine.agent import tools
from uncloud_engine.agent.artifacts import artifact_path, recorded_artifacts
from uncloud_engine.agent.graph import Task


def result(tmp_path, monkeypatch):
    monkeypatch.setattr(tools, 'WORKSPACE_DIR', tmp_path)
    monkeypatch.setattr(tools.settings, '_data', {'agent_device_access': False})
    path = tmp_path / 'notes.txt'
    path.write_text('verified')
    task = Task(id='write', description='Save', tool_id='fs_write', args={'path': 'notes.txt'},
                status='completed', output=f'Saved {path}')
    task.artifacts = recorded_artifacts(task)
    return task, path


def test_files_are_recorded_after_actions_and_changed_files_are_not_exported(tmp_path, monkeypatch):
    task, path = result(tmp_path, monkeypatch)
    assert artifact_path(task.to_dict(), 0) == path
    path.write_text('changed contents')
    with pytest.raises(ValueError, match='changed'):
        artifact_path(task.to_dict(), 0)


def test_symbolic_link_cannot_replace_a_recorded_result(tmp_path, monkeypatch):
    task, path = result(tmp_path, monkeypatch)
    other = tmp_path / 'private.txt'
    other.write_text('private')
    path.unlink()
    path.symlink_to(other)
    with pytest.raises(ValueError, match='moved'):
        artifact_path(task.to_dict(), 0)


def test_proposed_or_failed_paths_are_not_downloadable(tmp_path, monkeypatch):
    task, _ = result(tmp_path, monkeypatch)
    task.status = 'failed'
    with pytest.raises(ValueError):
        artifact_path(task.to_dict(), 0)
    assert recorded_artifacts(Task(id='read', description='', tool_id='fs_read',
                                   output='data')) == []
    assert recorded_artifacts(Task(id='python', description='', tool_id='python_exec',
                                   output=json.dumps({'outputs': None}))) == []


def test_downloads_are_scoped_to_the_run_owner(tmp_path, monkeypatch):
    from uncloud_engine import main
    task, path = result(tmp_path, monkeypatch)
    monkeypatch.setattr(main, 'principal_of', lambda request: 'owner')
    monkeypatch.setitem(main.user_events.data, 'runs', {'run': {
        'owner': 'owner', 'graph': {'tasks': {'write': task.to_dict()}}}})
    response = main.agent_artifact('run', 'write', 0, None)
    assert Path(response.path) == path
    monkeypatch.setattr(main, 'principal_of', lambda request: 'other')
    with pytest.raises(HTTPException) as exc:
        main.agent_artifact('run', 'write', 0, None)
    assert exc.value.status_code == 404


def test_authorized_read_back_exposes_a_verified_result_card(tmp_path, monkeypatch):
    _, path = result(tmp_path, monkeypatch)
    task = Task(id='read', description='Verify', tool_id='fs_read', args={'path': 'notes.txt'},
                status='completed', output='verified')
    task.artifacts = recorded_artifacts(task)
    assert artifact_path(task.to_dict(), 0) == path
