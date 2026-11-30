import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "shared"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from comfyui_adapter.workflows import apply_bindings, output_files


def test_bindings_patch_copy_only():
    workflow = {"3": {"inputs": {"text": "old", "seed": 1}}}
    patched = apply_bindings(workflow, {"prompt": {"node_id": "3", "field": "text"}}, {"prompt": "新镜头"})
    assert patched["3"]["inputs"]["text"] == "新镜头"
    assert workflow["3"]["inputs"]["text"] == "old"


def test_history_extracts_video_without_resubmitting():
    history = {"pid": {"status": {"status_str": "success"}, "outputs": {"9": {"videos": [{"filename": "shot.mp4", "subfolder": "", "type": "output"}]}}}}
    parsed = output_files(history, "pid")
    assert parsed["completed"] is True
    assert parsed["files"][0]["filename"] == "shot.mp4"


def test_missing_binding_fails(tmp_path=None):
    import pytest
    from film_studio.errors import FilmError
    with pytest.raises(FilmError):
        apply_bindings({"1": {"inputs": {}}}, {}, {"prompt": "x"})
