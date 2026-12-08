import io
import json
import sys
import urllib.error
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "shared"))
sys.path.insert(0, str(ROOT / "gateway"))

from film_studio.errors import FilmError

from gateway.orchestrator_client import HttpOrchestratorClient, build_gpu_client


class FakeResponse:
    def __init__(self, payload):
        self.payload = json.dumps(payload).encode("utf-8")

    def read(self):
        return self.payload

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def test_submit_posts_json_with_token():
    seen = {}

    def opener(request, timeout=None):
        seen["url"] = request.full_url
        seen["method"] = request.get_method()
        seen["body"] = json.loads(request.data.decode("utf-8"))
        seen["authorization"] = request.get_header("Authorization")
        seen["timeout"] = timeout
        return FakeResponse({"task_id": "task_1", "status": "queued"})

    client = HttpOrchestratorClient(
        "http://127.0.0.1:8765",
        token_env="FILM_TOKEN",
        timeout=7,
        opener=opener,
        environ={"FILM_TOKEN": "tok"},
    )
    result = client.submit({"engine": "qwen3_vl", "payload": {"video_path": "/data/a.mp4"}})
    assert result["task_id"] == "task_1"
    assert seen["url"] == "http://127.0.0.1:8765/api/gpu/tasks"
    assert seen["method"] == "POST"
    assert seen["authorization"] == "Bearer tok"
    assert seen["timeout"] == 7
    assert seen["body"]["engine"] == "qwen3_vl"


def test_get_encodes_task_id():
    seen = {}

    def opener(request, timeout=None):
        seen["url"] = request.full_url
        return FakeResponse({"task_id": "task/1"})

    client = HttpOrchestratorClient("http://127.0.0.1:8765", opener=opener)
    client.get("task/1")
    assert seen["url"].endswith("/api/gpu/tasks/task%2F1")


def test_remote_orchestrator_requires_token():
    client = HttpOrchestratorClient("http://10.0.0.9:8765", token_env="FILM_TOKEN", environ={})
    with pytest.raises(FilmError) as captured:
        client.status()
    assert captured.value.code == "orchestrator_token_missing"


def test_unreachable_orchestrator_becomes_typed_error():
    def opener(request, timeout=None):
        raise OSError("connection refused")

    client = HttpOrchestratorClient("http://127.0.0.1:8765", opener=opener)
    with pytest.raises(FilmError) as captured:
        client.status()
    assert captured.value.code == "orchestrator_unreachable"
    assert captured.value.status_code == 503


def test_http_error_is_preserved_from_orchestrator():
    def opener(request, timeout=None):
        body = json.dumps({"error": {"code": "peak_unmeasured", "message": "no benchmark", "details": {"profile": "qwen3_vl_4b"}}}).encode()
        raise urllib.error.HTTPError(request.full_url, 409, "Conflict", {}, io.BytesIO(body))

    client = HttpOrchestratorClient("http://127.0.0.1:8765", opener=opener)
    with pytest.raises(FilmError) as captured:
        client.submit({"engine": "qwen3_vl"})
    assert captured.value.code == "peak_unmeasured"
    assert captured.value.status_code == 409
    assert captured.value.details["profile"] == "qwen3_vl_4b"


def test_build_gpu_client_selects_mode():
    from film_studio.config import load_config

    config = load_config()
    assert build_gpu_client(config).__class__.__name__ == "LocalOrchestratorClient"

    config["orchestrator"] = {"mode": "http", "url": "http://127.0.0.1:8765", "timeout_seconds": 5}
    client = build_gpu_client(config)
    assert isinstance(client, HttpOrchestratorClient)
    assert client.base_url == "http://127.0.0.1:8765"

    config["orchestrator"] = {"mode": "http", "url": None}
    with pytest.raises(FilmError) as captured:
        build_gpu_client(config)
    assert captured.value.code == "orchestrator_unconfigured"

    config["orchestrator"] = {"mode": "http", "url": "127.0.0.1:8765"}
    with pytest.raises(FilmError) as captured:
        build_gpu_client(config)
    assert captured.value.code == "invalid_orchestrator_url"
