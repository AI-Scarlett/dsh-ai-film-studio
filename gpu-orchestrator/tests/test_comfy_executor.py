import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "shared"))
sys.path.insert(0, str(ROOT / "gpu-orchestrator"))

from film_studio.config import load_config
from film_studio.errors import FilmError

from gpu_orchestrator.comfy_executor import ComfyUIExecutor
from gpu_orchestrator.executor import RoutedExecutor


class FakeComfy:
    def __init__(self):
        self.freed = 0

    def free_models(self):
        self.freed += 1
        return {}

    def submit(self, workflow, *, client_id):
        return {"prompt_id": "prompt_1"}

    def history(self, prompt_id):
        return {}

    def view_url(self, filename, subfolder="", file_type="output"):
        return f"http://comfy/view?filename={filename}"


def config(tmp_path):
    cfg = load_config()
    cfg["comfyui"]["input_dir"] = str(tmp_path / "input")
    (tmp_path / "input").mkdir()
    cfg["profiles"]["h3_fl2va"] = {"estimated_peak_mb": 9000, "workflow_file": None, "bindings": {}}
    return cfg


def test_reference_images_are_copied_into_comfyui_input(tmp_path):
    cfg = config(tmp_path)
    source = tmp_path / "frame.png"
    source.write_bytes(b"png-bytes")
    executor = ComfyUIExecutor(cfg, client=FakeComfy())
    staged = executor.stage_references([str(source)])
    assert len(staged) == 1
    target = tmp_path / "input" / staged[0]
    assert target.read_bytes() == b"png-bytes"
    assert staged[0].endswith("frame.png")
    # A second call reuses the copy instead of making a new one.
    assert executor.stage_references([str(source)]) == staged


def test_missing_reference_fails_before_submission(tmp_path):
    executor = ComfyUIExecutor(config(tmp_path), client=FakeComfy())
    with pytest.raises(FilmError) as captured:
        executor.stage_references([str(tmp_path / "absent.png")])
    assert captured.value.code == "reference_missing"


def test_qwen_preparation_unloads_comfyui_models(tmp_path):
    client = FakeComfy()
    executor = ComfyUIExecutor(config(tmp_path), client=client)
    executor.prepare_for({"engine": "qwen3_vl"})
    assert client.freed == 1
    executor.prepare_for({"engine": "comfyui"})
    assert client.freed == 1


def test_routed_executor_prepares_other_workers():
    prepared = []

    class Worker:
        def __init__(self, name):
            self.name = name

        def prepare_for(self, task):
            prepared.append((self.name, task["engine"]))

        def start(self, task):
            return {}

        def poll(self, task):
            return {"status": "running"}

        def cancel(self, task):
            return {}

        def release(self, task):
            return {"released": True}

    router = RoutedExecutor({"qwen3_vl": Worker("qwen"), "comfyui": Worker("comfy")})
    router.prepare({"engine": "qwen3_vl"})
    assert prepared == [("comfy", "qwen3_vl")]
