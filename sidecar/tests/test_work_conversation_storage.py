from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from uncloud_engine.control_api import install
from uncloud_engine.user_events import EventStore


def test_work_history_is_encrypted_and_isolated_by_device(tmp_path):
    path = tmp_path / 'events.enc'
    events = EventStore(path, key=lambda: b't' * 32)
    app = FastAPI()
    install(app, events, SimpleNamespace(active=None), lambda: None, lambda: None,
            lambda request: request.headers.get('x-test-owner', 'desktop'))
    with TestClient(app) as client:
        session = {'turns': [{'id': 'one', 'goal': 'Private project details', 'status': 'done'}],
                   'background': [], 'contextStart': 0}
        assert client.post('/api/agent/conversation', json=session).status_code == 200
        assert client.get('/api/agent/conversation').json() == session
        phone = client.get('/api/agent/conversation', headers={'x-test-owner': 'phone'}).json()
        assert phone['turns'] == []
        assert b'Private project details' not in path.read_bytes()
        restored = EventStore(path, key=lambda: b't' * 32)
        assert restored.data['work_conversations']['desktop'] == session


def test_unreadable_history_is_not_overwritten(tmp_path):
    events = EventStore(tmp_path / 'events.enc', key=lambda: b't' * 32)
    events.error = 'Cannot decrypt existing history'
    app = FastAPI()
    install(app, events, SimpleNamespace(active=None), lambda: None, lambda: None,
            lambda request: 'desktop')
    with TestClient(app) as client:
        assert client.get('/api/agent/conversation').status_code == 503
        assert client.post('/api/agent/conversation', json={'turns': []}).status_code == 503
