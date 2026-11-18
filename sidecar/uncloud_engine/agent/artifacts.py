"""Result downloads are limited to files recorded after successful, authorized file actions."""
from __future__ import annotations

import json
from pathlib import Path

from .graph import Task


def recorded_artifacts(task: Task, args: dict | None = None) -> list[dict]:
    # These outputs come from local execution, never a model's proposed paths.
    args = task.args if args is None else args
    values = []
    if task.tool_id in {'document_write', 'python_exec'}:
        try:
            result = json.loads(task.output or '')
            values = result.get('outputs', []) if task.tool_id == 'python_exec' else [result]
        except (ValueError, AttributeError):
            return []
    elif task.tool_id in {'fs_write', 'fs_edit', 'fs_read', 'document_read', 'file_info'}:
        from .tools import _resolve_path

        try:
            values = [{'path': str(_resolve_path(args['path']))}]
        except (KeyError, ValueError, PermissionError):
            return []
    if not isinstance(values, list):
        return []
    artifacts = []
    for value in values:
        try:
            path = Path(value['path']).resolve(strict=True)
            if path.is_file():
                stat = path.stat()
                artifacts.append({'path': str(path), 'name': path.name,
                                  'size': stat.st_size, 'modified_ns': stat.st_mtime_ns})
        except (KeyError, TypeError, ValueError, OSError):
            continue
    return artifacts


def artifact_path(task: dict, index: int) -> Path:
    if task.get('status') != 'completed' or index < 0:
        raise ValueError('No completed file result')
    try:
        item = task['artifacts'][index]
    except (KeyError, IndexError, TypeError):
        raise ValueError('No such file result') from None
    path = Path(item['path'])
    if not path.is_absolute() or path.resolve(strict=True) != path or not path.is_file():
        raise ValueError('The result file has moved')
    from .tools import _resolve_path

    _resolve_path(str(path))  # Respect current device-access restrictions, including revocation.
    stat = path.stat()
    if stat.st_size != item['size'] or stat.st_mtime_ns != item['modified_ns']:
        raise ValueError('This file changed after the action. Ask Chisel to inspect it again.')
    return path
