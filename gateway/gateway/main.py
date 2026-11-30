from __future__ import annotations
import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from typing import Optional

from pydantic import BaseModel, Field

from film_studio.config import load_config
from film_studio.errors import FilmError
from film_studio.repository import ProjectRepository

from .auth import check_token
from .permissions import authorize


class ProjectIn(BaseModel):
    name: str
    brief: str = ""


class AssetIn(BaseModel):
    path: str
    kind: str
    source: str = "import"


class ScreenplayIn(BaseModel):
    title: str
    body: str
    author: str = "user"


class CollectionIn(BaseModel):
    items: list = Field(default_factory=list)


class StoryboardIn(BaseModel):
    title: str
    shot_ids: list = Field(default_factory=list)


class ShotIn(BaseModel):
    prompt: str = ""
    workflow: Optional[str] = None
    reference_assets: list = Field(default_factory=list)
    parameters: dict = Field(default_factory=dict)
    duration_seconds: Optional[float] = None
    seed: Optional[int] = None
    scene_id: Optional[str] = None
    negative_prompt: Optional[str] = None


class RenderIn(BaseModel):
    actor: str = "user"
    project_permission: bool = False
    idempotency_key: Optional[str] = None


class ReviewIn(BaseModel):
    target_type: str
    target_id: str
    decision: str
    reviewer: str
    notes: str = ""


class SkipIn(BaseModel):
    stage: str
    reason: str


class PermissionIn(BaseModel):
    action: str
    actor: str = "agent"
    confirmed: bool = False
    project_permission: bool = False


def create_app(config=None, repository=None, gpu_client=None):
    cfg = config or load_config(os.environ.get("FILM_STUDIO_CONFIG"))
    app = FastAPI(title="Film Integration Gateway", version="0.1.0")
    app.state.config = cfg
    app.state.repo = repository or ProjectRepository(cfg["paths"]["projects_root"])
    app.state.gpu = gpu_client or LocalOrchestratorClient()

    @app.exception_handler(FilmError)
    async def film_error(_request: Request, exc: FilmError):
        return JSONResponse(status_code=exc.status_code, content=exc.to_dict())

    @app.middleware("http")
    async def authenticate(request: Request, call_next):
        if request.url.path != "/health":
            check_token(request.headers, request.app.state.config)
        return await call_next(request)

    @app.get("/health")
    def health():
        return {"ok": True, "service": "film-gateway"}

    @app.post("/api/projects")
    def create_project(body: ProjectIn):
        return app.state.repo.create_project(body.name, brief=body.brief)

    @app.get("/api/projects")
    def list_projects():
        return {"projects": app.state.repo.list_projects()}

    @app.get("/api/projects/{project_id}")
    def get_project(project_id: str):
        return app.state.repo.get(project_id)

    @app.post("/api/projects/{project_id}/assets")
    def add_asset(project_id: str, body: AssetIn):
        return app.state.repo.add_asset(project_id, path=body.path, kind=body.kind, source=body.source)

    @app.post("/api/analysis")
    def submit_analysis(project_id: str, video_path: str, idempotency_key: Optional[str] = None):
        return app.state.gpu.submit({
            "task_type": "video_analysis",
            "engine": "qwen3_vl",
            "profile": "qwen3_vl_4b",
            "project_id": project_id,
            "priority": 6,
            "gpu_required": True,
            "idempotency_key": idempotency_key,
            "payload": {"video_path": video_path},
        })

    @app.post("/api/projects/{project_id}/analysis")
    def import_analysis(project_id: str, document: dict):
        return app.state.repo.import_analysis(project_id, document)

    @app.put("/api/projects/{project_id}/screenplay")
    def save_screenplay(project_id: str, body: ScreenplayIn):
        return app.state.repo.save_screenplay(project_id, title=body.title, body=body.body, author=body.author)

    @app.put("/api/projects/{project_id}/characters")
    def characters(project_id: str, body: CollectionIn):
        return {"characters": app.state.repo.save_characters(project_id, body.items)}

    @app.put("/api/projects/{project_id}/scenes")
    def scenes(project_id: str, body: CollectionIn):
        return {"locations": app.state.repo.save_locations(project_id, body.items)}

    @app.post("/api/projects/{project_id}/storyboards")
    def storyboard(project_id: str, body: StoryboardIn):
        return app.state.repo.create_storyboard(project_id, title=body.title, shot_ids=body.shot_ids)

    @app.post("/api/shots")
    def create_shot(project_id: str, body: ShotIn):
        return app.state.repo.create_shot(project_id, body.model_dump())

    @app.post("/api/shots/{shot_id}/render")
    def render_shot(shot_id: str, project_id: str, body: RenderIn):
        authorize("render_shot", actor=body.actor, project_permission=body.project_permission)
        project = app.state.repo.get(project_id)
        shot = next((item for item in project["shots"] if item["shot_id"] == shot_id), None)
        if shot is None:
            raise FilmError("not_found", "shot not found", status_code=404)
        if shot.get("workflow") not in {"h3_fl2va", "h3_ref2va"}:
            raise FilmError("workflow_not_allowed", "shot workflow must be h3_fl2va or h3_ref2va", status_code=409)
        task = app.state.gpu.submit({
            "task_type": "video_generation",
            "engine": "comfyui",
            "workflow": shot["workflow"],
            "profile": shot["workflow"],
            "project_id": project_id,
            "priority": 8,
            "gpu_required": True,
            "idempotency_key": body.idempotency_key or f"{project_id}:{shot_id}:{shot['workflow']}",
            "payload": {"shot_id": shot_id},
        })
        app.state.repo.update_shot_render(project_id, shot_id, {"status": "queued", "gpu_task_id": task.get("task_id"), "workflow": shot["workflow"]})
        return task

    @app.get("/api/shots/{shot_id}/renders")
    def renders(shot_id: str, project_id: str):
        project = app.state.repo.get(project_id)
        shot = next((item for item in project["shots"] if item["shot_id"] == shot_id), None)
        if shot is None:
            raise FilmError("not_found", "shot not found", status_code=404)
        return {"renders": shot.get("renders") or []}

    @app.post("/api/reviews")
    def review(project_id: str, body: ReviewIn):
        return app.state.repo.review(project_id, target_type=body.target_type, target_id=body.target_id, decision=body.decision, reviewer=body.reviewer, notes=body.notes)

    @app.post("/api/projects/{project_id}/skip")
    def skip(project_id: str, body: SkipIn):
        return app.state.repo.skip_stage(project_id, body.stage, body.reason)

    @app.post("/api/projects/{project_id}/export")
    def export_project(project_id: str):
        project = app.state.repo.get(project_id)
        destination = Path(app.state.config["paths"]["data_root"]) / "exports" / project_id
        destination.mkdir(parents=True, exist_ok=True)
        target = destination / "project.json"
        target.write_text(__import__("json").dumps(project, ensure_ascii=False, indent=2), encoding="utf-8")
        return app.state.repo.record_export(project_id, {"path": str(target), "status": "completed"})

    @app.post("/api/agent/authorize")
    def agent_authorize(body: PermissionIn):
        return authorize(body.action, actor=body.actor, confirmed=body.confirmed, project_permission=body.project_permission)

    @app.get("/api/gpu/status")
    def gpu_status():
        return app.state.gpu.status()

    @app.get("/api/gpu/queue")
    def gpu_queue():
        return app.state.gpu.queue()

    @app.post("/api/gpu/tasks")
    def gpu_submit(payload: dict):
        return app.state.gpu.submit(payload)

    @app.get("/api/gpu/tasks/{task_id}")
    def gpu_get(task_id: str):
        return app.state.gpu.get(task_id)

    @app.post("/api/gpu/tasks/{task_id}/cancel")
    def gpu_cancel(task_id: str):
        return app.state.gpu.cancel(task_id)

    @app.post("/api/gpu/maintenance")
    def gpu_maint(reason: str = "manual ComfyUI use"):
        return app.state.gpu.enter_maintenance(reason)

    @app.post("/api/gpu/maintenance/exit")
    def gpu_exit():
        return app.state.gpu.exit_maintenance()

    return app


class LocalOrchestratorClient:
    def __init__(self):
        self.tasks = {}

    def submit(self, payload):
        from film_studio.ids import new_id
        task = {"task_id": new_id("task"), "status": "queued", **payload}
        self.tasks[task["task_id"]] = task
        return task

    def get(self, task_id):
        if task_id not in self.tasks:
            raise FilmError("not_found", "task not found", status_code=404)
        return self.tasks[task_id]

    def queue(self):
        return {"tasks": list(self.tasks.values())}

    def status(self):
        return {"system_status": "idle", "mode": "gateway_local_stub"}

    def cancel(self, task_id):
        task = self.get(task_id)
        task["status"] = "cancelled"
        return task

    def enter_maintenance(self, reason):
        return {"maintenance": True, "reason": reason}

    def exit_maintenance(self):
        return {"maintenance": False}


app = None
