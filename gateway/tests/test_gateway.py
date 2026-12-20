import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "shared"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from film_studio.config import load_config
from film_studio.ids import new_id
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


def add_shot(client, project_id, **fields):
    repo = client.app.state.repo
    project = repo.get(project_id)
    item = {
        "shot_id": fields.get("shot_id") or new_id("shot"),
        "status": "draft",
        "review_status": "pending",
        "prompt": fields.get("prompt") or "",
        "negative_prompt": fields.get("negative_prompt"),
        "reference_assets": fields.get("reference_assets") or [],
        "parameters": fields.get("parameters") or {},
        "duration_seconds": fields.get("duration_seconds"),
        "seed": fields.get("seed"),
        "scene_id": fields.get("scene_id"),
    }
    project["shots"].append(item)
    repo._write(project, "test_shot_created", {"shot_id": item["shot_id"]})
    return item


def approval_payload(screenplay):
    return {
        "target_type": "screenplay",
        "target_id": screenplay["screenplay_id"],
        "decision": "approved",
        "reviewer": "user",
        "screenplay_version": screenplay["version"],
        "score_report": {
            "total_score": 90,
            "format_passed": True,
            "compliance_veto": False,
            "ai_checks": [{"passed": True}],
            "score_spread": 0,
        },
    }


def test_project_screenplay_and_review_gate(client):
    headers = {"authorization": "Bearer test-token"}
    created = client.post("/api/projects", headers=headers, json={"name": "示例短片"}).json()
    project_id = created["project_id"]
    saved = client.put(f"/api/projects/{project_id}/screenplay", headers=headers, json={"title": "第一稿", "body": "内景"})
    assert saved.status_code == 200
    review = client.post("/api/reviews", headers=headers, params={"project_id": project_id}, json=approval_payload(saved.json()))
    assert review.status_code == 200
    overwrite = client.put(f"/api/projects/{project_id}/screenplay", headers=headers, json={"title": "覆盖", "body": "不行"})
    assert overwrite.status_code == 409


def test_project_brief_can_be_updated(client):
    headers = {"authorization": "Bearer test-token"}
    created = client.post("/api/projects", headers=headers, json={"name": "故事项目", "brief": "初始故事"}).json()
    project_id = created["project_id"]
    updated = client.put(f"/api/projects/{project_id}", headers=headers, json={
        "name": "故事项目改名",
        "brief": "顾言用三块钱买下旧琴箱，想修好给失明的妹妹。",
    })
    assert updated.status_code == 200
    assert updated.json()["name"] == "故事项目改名"
    assert "旧琴箱" in updated.json()["brief"]
    reloaded = client.get(f"/api/projects/{project_id}", headers=headers).json()
    assert reloaded["brief"].startswith("顾言")
    narrative = client.put(f"/api/projects/{project_id}", headers=headers, json={
        "narrative": {"genre": "悬疑推理", "sub_genre": "密室悬疑", "narrative_structure": "限知叙事"},
    })
    assert narrative.status_code == 200
    assert narrative.json()["narrative_design"]["sub_genre"] == "密室悬疑"
    revisions = client.get(f"/api/projects/{project_id}/revisions", headers=headers).json()["revisions"]
    assert any("project_updated" in str(item.get("event")) for item in revisions)


def test_agent_cannot_update_nodes(client):
    response = client.post("/api/agent/authorize", headers={"authorization": "Bearer test-token"}, json={"action": "update_model_or_nodes", "actor": "agent"})
    assert response.status_code == 403


def test_upload_streams_asset_into_ingest_root(tmp_path, monkeypatch):
    monkeypatch.setenv("FILM_STUDIO_API_TOKEN", "test-token")
    cfg = load_config()
    cfg["paths"]["projects_root"] = str(tmp_path / "projects")
    cfg["paths"]["data_root"] = str(tmp_path)
    cfg["paths"]["ingest_root"] = str(tmp_path / "ingest")
    app = create_app(cfg, ProjectRepository(cfg["paths"]["projects_root"]))
    test_client = TestClient(app)
    headers = {"authorization": "Bearer test-token"}
    project_id = test_client.post("/api/projects", headers=headers, json={"name": "上传测试"}).json()["project_id"]

    response = test_client.post(
        f"/api/projects/{project_id}/assets/upload?kind=image&filename=poster 01.png",
        headers=headers,
        content=b"fake-png-bytes",
    )
    assert response.status_code == 200
    asset = response.json()
    assert asset["kind"] == "image"
    assert asset["source"] == "upload"
    assert asset["bytes"] == len(b"fake-png-bytes")
    assert asset["sha256"]
    stored = Path(asset["path"])
    assert stored.read_bytes() == b"fake-png-bytes"
    assert stored.parent == tmp_path / "ingest" / project_id
    assert " " not in stored.name
    rejected = test_client.post(
        f"/api/projects/{project_id}/assets/upload?kind=video&filename=clip.mp4",
        headers=headers,
        content=b"fake-mp4-bytes",
    )
    assert rejected.status_code == 400


def test_upload_rejects_empty_body(tmp_path, monkeypatch):
    monkeypatch.setenv("FILM_STUDIO_API_TOKEN", "test-token")
    cfg = load_config()
    cfg["paths"]["projects_root"] = str(tmp_path / "projects")
    cfg["paths"]["data_root"] = str(tmp_path)
    cfg["paths"]["ingest_root"] = str(tmp_path / "ingest")
    app = create_app(cfg, ProjectRepository(cfg["paths"]["projects_root"]))
    test_client = TestClient(app)
    headers = {"authorization": "Bearer test-token"}
    project_id = test_client.post("/api/projects", headers=headers, json={"name": "空上传"}).json()["project_id"]
    response = test_client.post(f"/api/projects/{project_id}/assets/upload", headers=headers, content=b"")
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "empty_upload"


def test_shot_can_be_edited_after_creation(client):
    headers = {"authorization": "Bearer test-token"}
    project_id = client.post("/api/projects", headers=headers, json={"name": "改镜头"}).json()["project_id"]
    shot = add_shot(client, project_id, prompt="原始提示词", duration_seconds=5)
    response = client.put(
        f"/api/projects/{project_id}/shots/{shot['shot_id']}",
        headers=headers,
        json={"prompt": "改过的提示词", "seed": 42, "duration_seconds": 8},
    )
    assert response.status_code == 200
    updated = response.json()
    assert updated["prompt"] == "改过的提示词"
    assert updated["seed"] == 42
    assert updated["duration_seconds"] == 8
    project = client.get(f"/api/projects/{project_id}", headers=headers).json()
    assert project["shots"][0]["prompt"] == "改过的提示词"
    assert project["events"][-1]["event"] == "shot_updated"


def test_revisions_are_listed_and_can_be_restored(client):
    headers = {"authorization": "Bearer test-token"}
    project_id = client.post("/api/projects", headers=headers, json={"name": "版本回滚"}).json()["project_id"]
    client.put(f"/api/projects/{project_id}/screenplay", headers=headers, json={"title": "第一稿", "body": "内景"})
    listed = client.get(f"/api/projects/{project_id}/revisions", headers=headers).json()["revisions"]
    assert len(listed) >= 2
    assert listed[0]["revision"] == 1
    assert {item["event"] for item in listed} >= {"project_created", "screenplay_saved"}
    restore = client.post(f"/api/projects/{project_id}/revisions/0001/restore", headers=headers)
    assert restore.status_code == 200
    restored = restore.json()
    assert restored["stage"] == "created"
    assert restored["screenplays"] == []
    after = client.get(f"/api/projects/{project_id}/revisions", headers=headers).json()["revisions"]
    assert after[-1]["event"] == "revision_restored"
    assert len(after) == len(listed) + 1


def test_restore_rejects_an_unknown_revision(client):
    headers = {"authorization": "Bearer test-token"}
    project_id = client.post("/api/projects", headers=headers, json={"name": "缺版本"}).json()["project_id"]
    assert client.post(f"/api/projects/{project_id}/revisions/9999/restore", headers=headers).status_code == 404
    assert client.post(f"/api/projects/{project_id}/revisions/..%2F..%2Fetc/restore", headers=headers).status_code in (400, 404)


def test_approved_screenplay_can_be_revised_with_explicit_request(client):
    headers = {"authorization": "Bearer test-token"}
    project_id = client.post("/api/projects", headers=headers, json={"name": "改稿"}).json()["project_id"]
    first = client.put(
        f"/api/projects/{project_id}/screenplay", headers=headers,
        json={"title": "第一稿", "body": "内景"},
    ).json()
    approved = client.post(
        "/api/reviews", headers=headers, params={"project_id": project_id},
        json=approval_payload(first),
    )
    assert approved.status_code == 200

    revised = client.put(
        f"/api/projects/{project_id}/screenplay", headers=headers,
        json={"title": "第二稿", "body": "外景", "revision_request": True},
    )
    assert revised.status_code == 200
    second = revised.json()
    assert second["version"] == 2
    assert second["status"] == "draft"
    assert second["screenplay_id"] != first["screenplay_id"]

    project = client.get(f"/api/projects/{project_id}", headers=headers).json()
    assert [item["version"] for item in project["screenplays"]] == [1, 2]
    assert [item["status"] for item in project["screenplays"]] == ["approved", "draft"]
    assert project["screenplays"][0]["title"] == "第一稿"
    assert project["events"][-1]["event"] == "screenplay_revision_requested"


def test_screenplay_breakdown_import_gate_and_reimport_replaces_shots(client):
    headers = {"authorization": "Bearer test-token"}
    project_id = client.post("/api/projects", headers=headers, json={"name": "剧本拆解"}).json()["project_id"]
    screenplay = client.put(
        f"/api/projects/{project_id}/screenplay", headers=headers,
        json={"title": "第一稿", "body": "内景"},
    ).json()
    breakdown = {
        "source": {"kind": "screenplay"},
        "screenplay_version": 1,
        "characters": [{"id": "character_001", "name": "阿明", "description": "主角"}],
        "scenes": [{"id": "scene_001", "name": "火锅店", "description": "夜，室内"}],
        "shots": [
            {"id": "decomp_001_001", "name": "镜头 1", "prompt": "阿明推门进店", "duration_seconds": 5},
            {"id": "decomp_001_002", "name": "镜头 2", "prompt": "阿明坐下", "duration_seconds": 4},
        ],
    }

    gated = client.post(f"/api/projects/{project_id}/analysis", headers=headers, json=breakdown)
    assert gated.status_code == 409
    assert gated.json()["error"]["code"] == "screenplay_review_required"
    project = client.get(f"/api/projects/{project_id}", headers=headers).json()
    assert project["analysis_reports"] == []
    assert project["shots"] == []

    manual = add_shot(client, project_id, prompt="手工镜头")
    approved = client.post(
        "/api/reviews", headers=headers, params={"project_id": project_id},
        json=approval_payload(screenplay),
    )
    assert approved.status_code == 200

    imported = client.post(f"/api/projects/{project_id}/analysis", headers=headers, json=breakdown)
    assert imported.status_code == 200
    project = client.get(f"/api/projects/{project_id}", headers=headers).json()
    assert [item["name"] for item in project["characters"]] == ["阿明"]
    assert [item["name"] for item in project["locations"]] == ["火锅店"]
    assert project["stage"] == "analysis_imported"
    decomposition = [shot for shot in project["shots"] if shot.get("source") == "decomposition"]
    assert len(decomposition) == 2
    assert all(shot["screenplay_version"] == 1 for shot in decomposition)
    assert any(shot["shot_id"] == manual["shot_id"] for shot in project["shots"])
    assert len({shot["shot_id"] for shot in project["shots"]}) == 3

    again = client.post(f"/api/projects/{project_id}/analysis", headers=headers, json=breakdown)
    assert again.status_code == 200
    project = client.get(f"/api/projects/{project_id}", headers=headers).json()
    decomposition = [shot for shot in project["shots"] if shot.get("source") == "decomposition"]
    assert len(decomposition) == 2
    assert len(project["shots"]) == 3
    assert any(shot["shot_id"] == manual["shot_id"] for shot in project["shots"])
    assert len(project["analysis_reports"]) == 2


def test_apply_shot_prompts_updates_two_shots_in_one_revision(client):
    headers = {"authorization": "Bearer test-token"}
    project_id = client.post("/api/projects", headers=headers, json={"name": "批量改词"}).json()["project_id"]
    first = add_shot(client, project_id, prompt="第一镜")
    second = add_shot(client, project_id, prompt="第二镜", duration_seconds=3)
    before = client.get(f"/api/projects/{project_id}/revisions", headers=headers).json()["revisions"]

    response = client.post(
        f"/api/projects/{project_id}/shots/apply", headers=headers,
        json={"shots": [
            {"shot_id": first["shot_id"], "prompt": "新第一镜", "seed": 7},
            {"shot_id": second["shot_id"], "prompt": "新第二镜", "duration_seconds": 4.5},
        ]},
    )
    assert response.status_code == 200
    updated = response.json()
    assert {item["shot_id"] for item in updated} == {first["shot_id"], second["shot_id"]}

    project = client.get(f"/api/projects/{project_id}", headers=headers).json()
    by_id = {shot["shot_id"]: shot for shot in project["shots"]}
    assert by_id[first["shot_id"]]["prompt"] == "新第一镜"
    assert by_id[first["shot_id"]]["seed"] == 7
    assert by_id[second["shot_id"]]["prompt"] == "新第二镜"
    assert by_id[second["shot_id"]]["duration_seconds"] == 4.5
    applied = project["events"][-1]
    assert applied["event"] == "shot_prompts_applied"
    assert applied["details"]["count"] == 2
    assert applied["details"]["shot_ids"] == [first["shot_id"], second["shot_id"]]

    after = client.get(f"/api/projects/{project_id}/revisions", headers=headers).json()["revisions"]
    assert len(after) == len(before) + 1
    assert after[-1]["event"] == "shot_prompts_applied"

    missing = client.post(
        f"/api/projects/{project_id}/shots/apply", headers=headers,
        json={"shots": [
            {"shot_id": first["shot_id"], "prompt": "不应写入"},
            {"shot_id": "shot_missing", "prompt": "不存在"},
        ]},
    )
    assert missing.status_code == 404
    project = client.get(f"/api/projects/{project_id}", headers=headers).json()
    by_id = {shot["shot_id"]: shot for shot in project["shots"]}
    assert by_id[first["shot_id"]]["prompt"] == "新第一镜"

    empty = client.post(f"/api/projects/{project_id}/shots/apply", headers=headers, json={"shots": []})
    assert empty.status_code == 400
    assert empty.json()["error"]["code"] == "invalid_payload"


def test_project_world_defaults_and_character_profile_roundtrip(client):
    headers = {"authorization": "Bearer test-token"}
    created = client.post("/api/projects", headers=headers, json={
        "name": "双层人设",
        "world_defaults": {"ethnicity": "东亚裔 / 黄种人", "cultural_style": "现代都市商务"},
    })
    assert created.status_code == 200
    project_id = created.json()["project_id"]
    assert created.json()["world_defaults"] == {
        "ethnicity": "东亚裔 / 黄种人",
        "cultural_style": "现代都市商务",
    }

    updated = client.put(f"/api/projects/{project_id}", headers=headers, json={
        "world_defaults": {"cultural_style": "赛博朋克 / 未来机能风"},
    })
    assert updated.status_code == 200
    assert updated.json()["world_defaults"] == {
        "ethnicity": "东亚裔 / 黄种人",
        "cultural_style": "赛博朋克 / 未来机能风",
    }

    cast = client.put(f"/api/projects/{project_id}/characters", headers=headers, json={
        "items": [{"name": "塔里克", "ethnicity": "中东 / 阿拉伯裔", "cultural_style": "现代街头休闲"}],
    })
    assert cast.status_code == 200
    assert cast.json()["characters"][0]["ethnicity"] == "中东 / 阿拉伯裔"
    assert cast.json()["characters"][0]["cultural_style"] == "现代街头休闲"


def test_authoring_contract_survives_gateway_roundtrip(client):
    client.headers["Authorization"] = "Bearer test-token"
    created = client.post("/api/projects", json={"name": "Roundtrip"}).json()
    url = "/api/projects/" + created["project_id"]
    story = {"status": "COMPLETED", "input": {"duration": "50-70 秒", "requirement": "保留对白"}}
    world = {"exact_era": "1998年", "tone_style": "暗青"}
    bible = {"timeline": [{"id": "T01"}]}
    result = client.put(url, json={"story_development": story, "world_defaults": world})
    assert result.status_code == 200
    script = client.put(url + "/screenplay", json={"title": "试稿", "body": "第一场", "asset_bible": bible})
    assert script.status_code == 200
    client.put(url, json={"brief": "新稿"})
    saved = client.get(url).json()
    assert saved["story_development"] == story
    assert all(saved["world_defaults"][key] == value for key, value in world.items())
    assert saved["screenplays"][-1]["asset_bible"] == bible
