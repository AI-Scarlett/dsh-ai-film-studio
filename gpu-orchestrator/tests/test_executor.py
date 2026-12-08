import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "shared"))
sys.path.insert(0, str(ROOT / "gpu-orchestrator"))

from film_studio.config import load_config
from film_studio.errors import FilmError

from gpu_orchestrator.executor import RoutedExecutor, SubprocessExecutor


def make_config(tmp_path):
    config = load_config()
    config["paths"]["data_root"] = str(tmp_path)
    config["paths"]["script_ai_command"] = [
        "/opt/script-ai/.venv/bin/python",
        "run.py",
        "--video",
        "{video}",
        "--output",
        "{output_dir}",
        "--project",
        "{project_id}",
    ]
    return config


def test_worker_command_receives_video_and_output_dir(tmp_path):
    executor = SubprocessExecutor(make_config(tmp_path))
    task = {
        "task_id": "task_1",
        "engine": "qwen3_vl",
        "project_id": "project_1",
        "payload": {"video_path": "/data/in.mp4"},
    }
    command = executor._command(task)
    assert command[3] == "/data/in.mp4"
    assert command[5] == str(tmp_path / "analysis" / "project_1" / "task_1")
    assert command[7] == "project_1"


def test_unknown_placeholder_fails_before_launching(tmp_path):
    config = make_config(tmp_path)
    config["paths"]["script_ai_command"] = ["/opt/script-ai/run.py", "{no_such_field}"]
    executor = SubprocessExecutor(config)
    with pytest.raises(FilmError) as captured:
        executor._command({"task_id": "t", "engine": "qwen3_vl", "payload": {}})
    assert captured.value.code == "invalid_command_template"


def test_missing_worker_command_is_reported(tmp_path):
    config = make_config(tmp_path)
    config["paths"]["script_ai_command"] = []
    executor = SubprocessExecutor(config)
    with pytest.raises(FilmError) as captured:
        executor.start({"task_id": "t", "engine": "qwen3_vl", "payload": {}})
    assert captured.value.code == "worker_unconfigured"


def test_payload_argv_takes_precedence(tmp_path):
    executor = SubprocessExecutor(make_config(tmp_path))
    task = {"task_id": "t", "engine": "cpu", "payload": {"argv": ["ffmpeg", "-version"]}}
    assert executor._command(task) == ["ffmpeg", "-version"]


def test_routed_executor_dispatches_by_engine():
    calls = []

    class FakeWorker:
        def __init__(self, name):
            self.name = name

        def start(self, task):
            calls.append((self.name, task["engine"]))
            return {"mode": self.name}

        def poll(self, task):
            return {"status": "running"}

        def cancel(self, task):
            return {"cancelled": True}

        def release(self, task):
            return {"released": True}

    router = RoutedExecutor({"qwen3_vl": FakeWorker("qwen"), "comfyui": FakeWorker("comfy")})
    router.start({"task_id": "a", "engine": "qwen3_vl"})
    router.start({"task_id": "b", "engine": "comfyui"})
    assert calls == [("qwen", "qwen3_vl"), ("comfy", "comfyui")]
    with pytest.raises(FilmError) as captured:
        router.start({"task_id": "c", "engine": "unknown"})
    assert captured.value.code == "worker_unconfigured"
