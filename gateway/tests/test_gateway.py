import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "shared"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from film_studio.config import load_config
from film_studio.repository import ProjectRepository

from gateway.main import create_app


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("FILM_STUDIO_API_TOKEN", "test-token")
    cfg = load_config()
    cfg["paths"]["projects_root"] = str(tmp_path / "projects")
    cfg["paths"]["data_root"] = str(tmp_path)
    app = create_app(cfg, ProjectRepository(cfg["paths"]["projects_root"]))
    return TestClient(app)


def test_project_screenplay_and_review_gate(client):
    headers = {"authorization": "Bearer test-token"}
    created = client.post("/api/projects", headers=headers, json={"name": "示例短片"}).json()
    project_id = created["project_id"]
    saved = client.put(f"/api/projects/{project_id}/screenplay", headers=headers, json={"title": "第一稿", "body": "内景"})
    assert saved.status_code == 200
    review = client.post("/api/reviews", headers=headers, params={"project_id": project_id}, json={"target_type": "screenplay", "target_id": saved.json()["screenplay_id"], "decision": "approved", "reviewer": "user"})
    assert review.status_code == 200
    overwrite = client.put(f"/api/projects/{project_id}/screenplay", headers=headers, json={"title": "覆盖", "body": "不行"})
    assert overwrite.status_code == 409


def test_agent_cannot_update_nodes(client):
    response = client.post("/api/agent/authorize", headers={"authorization": "Bearer test-token"}, json={"action": "update_model_or_nodes", "actor": "agent"})
    assert response.status_code == 403
