"""Interactive replies must not require invented actions or relax tool validation."""
import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest

from uncloud_engine.agent import orchestrator as module

SPECS = [{'id': 'fs_write', 'args': ['path', 'content']}]


@pytest.fixture
def active(monkeypatch):
    current = SimpleNamespace(engine='gguf', base_url='http://test', inference_profile={
        'capabilities': {'native_tools': True, 'fields': [], 'reasoning': {'levels': ['auto']}}})
    monkeypatch.setattr(module.engine_manager, 'active', current)
    monkeypatch.setattr(module, '_active_tool_specs', lambda: SPECS)
    monkeypatch.setattr(module.Orchestrator, '_persist_plan', lambda *args: None)
    return current


def respond(monkeypatch, message, finish='stop'):
    requests = []
    async def completion(client, url, json, timeout):
        requests.append(json)
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'choices': [{'message': message, 'finish_reason': finish}]})
    monkeypatch.setattr(module, '_completion', completion)
    return requests


@pytest.mark.parametrize('reply', ["Ready. What would you like to work on?", 'Which folder?'])
def test_normal_reply_or_clarification_needs_no_actions(active, monkeypatch, reply):
    requests = respond(monkeypatch, {'content': reply})
    runner = AsyncMock()
    persist = AsyncMock()
    monkeypatch.setattr(module.Orchestrator, '_persist_plan', persist)
    monkeypatch.setattr(module, 'run_tool', runner)
    async def exercise():
        planner = module.Orchestrator()
        graph = await planner.plan('Ready to work?', allow_response=True)
        async def update(graph):
            pass
        return await planner.run(graph, update)
    graph = asyncio.run(exercise())
    assert graph.response == reply and not graph.tasks
    assert len(requests) == 1
    assert requests[0]['messages'] == [{'role': 'user', 'content': 'Ready to work?'}]
    assert 'response_format' not in requests[0]
    runner.assert_not_called()
    persist.assert_not_called()


def test_follow_up_uses_actual_conversation_roles_without_a_new_system_prompt(active, monkeypatch):
    requests = respond(monkeypatch, {'content': 'Ready.'})
    history = [{'role': 'user', 'content': 'Use notes.txt'},
               {'role': 'assistant', 'content': 'Saved notes.txt; verified beta.'}]
    asyncio.run(module.Orchestrator().plan('Now read it', history, allow_response=True))
    assert requests[0]['messages'] == history + [{'role': 'user', 'content': 'Now read it'}]


@pytest.mark.parametrize('message,finish', [({'content': ''}, 'stop'),
    ({'content': 'Ready'}, 'tool_calls'),
    ({'tool_calls': [{'function': {'name': 'unknown', 'arguments': '{}'}}]}, 'tool_calls')])
def test_bad_actions_and_empty_outputs_still_fail(active, monkeypatch, message, finish):
    respond(monkeypatch, message, finish)
    with pytest.raises(RuntimeError, match='No tools were run'):
        asyncio.run(module.Orchestrator().plan('Work', allow_response=True))


def test_legacy_backend_has_small_structured_reply_alternative(active, monkeypatch):
    active.inference_profile = {'capabilities': {
        'fields': ['response_format'], 'reasoning': {'levels': ['auto']}}}
    requests = respond(monkeypatch, {'content': json.dumps({'tasks': {}, 'response': 'Ready.'})})
    graph = asyncio.run(module.Orchestrator().plan('Hello', allow_response=True))
    assert graph.response == 'Ready.' and not graph.tasks
    contract = json.loads(requests[0]['messages'][0]['content'])
    assert contract['output']['response'] == 'string' and contract['tasks_min'] == 0
    assert not {'identity', 'date', 'persona'} & contract.keys()


def test_greeting_with_no_tools_enabled_still_responds(active, monkeypatch):
    monkeypatch.setattr(module, '_active_tool_specs', lambda: [])
    respond(monkeypatch, {'content': 'Hello.'})
    graph = asyncio.run(module.Orchestrator().plan('Hi', allow_response=True))
    assert graph.response == 'Hello.'


def test_automation_still_requires_actions_on_first_turn(active, monkeypatch):
    respond(monkeypatch, {'content': 'Done'})
    with pytest.raises(RuntimeError, match='at least one task'):
        asyncio.run(module.Orchestrator().plan('Create notes.txt'))


def test_interactive_socket_delivers_a_reply_without_fake_tasks_or_completion_alert(
    active, monkeypatch, tmp_path,
):
    from contextlib import nullcontext

    from uncloud_engine import main, power
    from uncloud_engine.user_events import EventStore

    monkeypatch.setattr(main, 'require_token_ws', lambda socket: True)
    monkeypatch.setattr(main, 'principal_of_ws', lambda socket: 'test')
    monkeypatch.setattr(main, '_agent_runs', {})
    monkeypatch.setattr(main, 'automations_service', SimpleNamespace(current=None))
    events = EventStore(tmp_path / 'events.enc', key=lambda: b't' * 32)
    monkeypatch.setattr(main, 'user_events', events)
    monkeypatch.setattr(power, 'keep_awake', lambda reason: nullcontext())
    async def completion(client, url, json, timeout, on_text):
        assert json['messages'] == [{'role': 'user', 'content': 'Ready to work?'}]
        await on_text('Ready.')
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'choices': [{'message': {'content': 'Ready.'}, 'finish_reason': 'stop'}]})
    monkeypatch.setattr(module, '_completion', completion)
    class Socket:
        def __init__(self):
            self.messages = []
        async def accept(self):
            pass
        async def receive_text(self):
            return json.dumps({'run_id': 'a' * 32, 'goal': 'Ready to work?',
                               'inherit_defaults': False})
        async def send_json(self, message):
            self.messages.append(message)
    socket = Socket()
    asyncio.run(main.agent_ws(socket))
    assert socket.messages[-1]['type'] == 'done'
    assert socket.messages[-1]['graph']['response'] == 'Ready.'
    assert socket.messages[-1]['graph']['tasks'] == {}
    assert any(m['type'] == 'assistant_text' and m['text'] == 'Ready.' for m in socket.messages)
    assert not events.data['events']
    assert not main._agent_runs


def test_follow_up_keeps_actual_tool_messages_instead_of_assistant_action_json(active, monkeypatch):
    history = [
        {'role': 'user', 'content': 'Write notes.txt'},
        {'role': 'assistant', 'content': '', 'tool_calls': [{
            'id': 'write', 'type': 'function', 'function': {
                'name': 'fs_write', 'arguments': '{"path":"notes.txt","content":"alpha"}'}}]},
        {'role': 'tool', 'tool_call_id': 'write', 'content': 'Saved notes.txt'},
        {'role': 'assistant', 'content': 'Saved.'},
    ]
    requests = respond(monkeypatch, {'tool_calls': [{'type': 'function', 'function': {
        'name': 'fs_write', 'arguments': '{"path":"notes.txt","content":"beta"}'}}]})
    graph = asyncio.run(module.Orchestrator().plan('Change that file to beta', history,
                                                 allow_response=True))
    expected = history + [{'role': 'user', 'content': 'Change that file to beta'}]
    assert requests[0]['messages'] == expected
    assert graph.tasks['call_1'].args == {'path': 'notes.txt', 'content': 'beta'}
    from uncloud_engine.compaction import transcript
    retained = transcript(history)
    assert 'Saved notes.txt' in retained and 'fs_write' in retained
