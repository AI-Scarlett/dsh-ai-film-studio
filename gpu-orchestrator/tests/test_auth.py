import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "shared"))
sys.path.insert(0, str(ROOT / "gpu-orchestrator"))

from film_studio.config import load_config

from gpu_orchestrator.main import create_app


class StubScheduler:
    def status(self):
        return {"system_status": "idle"}


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("FILM_STUDIO_DISABLE_TICKER", "1")
    monkeypatch.delenv("FILM_STUDIO_ORCHESTRATOR_TOKEN", raising=False)
    monkeypatch.delenv("FILM_STUDIO_ALLOW_INSECURE_LOCAL", raising=False)
    app = create_app(load_config(), scheduler=StubScheduler())
    with TestClient(app) as test_client:
        yield test_client


def test_health_stays_public(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["service"] == "gpu-orchestrator"


def test_token_is_required_once_configured(client, monkeypatch):
    # No token configured: fail closed even for a local caller.
    assert client.get("/api/gpu/status").status_code == 503

    monkeypatch.setenv("FILM_STUDIO_ORCHESTRATOR_TOKEN", "orch-token")
    assert client.get("/api/gpu/status").status_code == 401
    assert client.get("/api/gpu/status", headers={"authorization": "Bearer wrong"}).status_code == 401
    ok = client.get("/api/gpu/status", headers={"authorization": "Bearer orch-token"})
    assert ok.status_code == 200
    assert ok.json()["system_status"] == "idle"
