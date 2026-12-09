from __future__ import annotations
import os
import re
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from typing import Optional

from pydantic import BaseModel, Field

from film_studio.config import load_config
from film_studio.errors import FilmError
from film_studio.ids import new_id
from film_studio.repository import ProjectRepository

from .auth import check_token
from .permissions import authorize


class ProjectIn(BaseModel):
    name: str
    brief: str = ""


class ProjectPatch(BaseModel):
    name: Optional[str] = None
    brief: Optional[str] = None


class AssetIn(BaseModel):
    path: str
    kind: str
    source: str = "import"


class ScreenplayIn(BaseModel):
    title: str
    body: str
    author: str = "user"
    revision_request: bool = False


class CollectionIn(BaseModel):
    items: list = Field(default_factory=list)


class StoryboardIn(BaseModel):
    title: str
    shot_ids: list = Field(default_factory=list)


class ShotIn(BaseModel):
    prompt: str = ""
    reference_assets: list = Field(default_factory=list)
    parameters: dict = Field(default_factory=dict)
    duration_seconds: Optional[float] = None
    seed: Optional[int] = None
    scene_id: Optional[str] = None
    negative_prompt: Optional[str] = None


class ShotPatchIn(BaseModel):
    """Fields a planned shot may be edited with after creation."""

    prompt: Optional[str] = None
    negative_prompt: Optional[str] = None
    reference_assets: Optional[list] = None
    parameters: Optional[dict] = None
    duration_seconds: Optional[float] = None
    seed: Optional[int] = None
    scene_id: Optional[str] = None


class ShotPromptPatchIn(ShotPatchIn):
    """One entry of a batched prompt edit; every shot id must exist."""

    shot_id: str


class ShotPromptsIn(BaseModel):
    shots: list[ShotPromptPatchIn] = Field(default_factory=list)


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


def create_app(config=None, repository=None):
    cfg = config or load_config(os.environ.get("FILM_STUDIO_CONFIG"))
    app = FastAPI(title="Film Integration Gateway", version="0.1.0")
    app.state.config = cfg
    app.state.repo = repository or ProjectRepository(cfg["paths"]["projects_root"])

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

    @app.put("/api/projects/{project_id}")
    def update_project(project_id: str, body: ProjectPatch):
        return app.state.repo.update_project(project_id, name=body.name, brief=body.brief)

    @app.post("/api/projects/{project_id}/assets")
    def add_asset(project_id: str, body: AssetIn):
        return app.state.repo.add_asset(project_id, path=body.path, kind=body.kind, source=body.source)

    @app.post("/api/projects/{project_id}/assets/upload")
    async def upload_asset(project_id: str, request: Request, kind: str = "video", filename: str = "upload.bin"):
        """Stream raw bytes from another machine into the ingest directory.

        A browser or the DSH plugin may run on a different host than the
        gateway, where a local file ``path`` is meaningless. The body is
        streamed to ``paths.ingest_root`` and registered as a normal asset, so
        later screenplay and breakdown calls can reference one server-side path.
        """
        app.state.repo.get(project_id)
        safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", filename or "upload.bin")[:120] or "upload.bin"
        target_dir = Path(app.state.config["paths"]["ingest_root"]) / project_id
        target_dir.mkdir(parents=True, exist_ok=True)
        target = target_dir / f"{new_id('upload')}-{safe_name}"
        limit_bytes = int(app.state.config["paths"].get("max_upload_mb") or 8192) * 1024 * 1024
        size = 0
        try:
            with target.open("wb") as handle:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > limit_bytes:
                        raise FilmError("upload_too_large", f"upload exceeds {limit_bytes} bytes", status_code=413)
                    handle.write(chunk)
        except FilmError:
            target.unlink(missing_ok=True)
            raise
        if size == 0:
            target.unlink(missing_ok=True)
            raise FilmError("empty_upload", "request body is empty", status_code=400)
        return app.state.repo.add_asset(project_id, path=str(target), kind=kind, source="upload")

    @app.post("/api/projects/{project_id}/analysis")
    def import_analysis(project_id: str, document: dict):
        return app.state.repo.import_analysis(project_id, document)

    @app.put("/api/projects/{project_id}/screenplay")
    def save_screenplay(project_id: str, body: ScreenplayIn):
        return app.state.repo.save_screenplay(
            project_id,
            title=body.title,
            body=body.body,
            author=body.author,
            revision_request=body.revision_request,
        )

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

    @app.put("/api/projects/{project_id}/shots/{shot_id}")
    def update_shot(project_id: str, shot_id: str, body: ShotPatchIn):
        patch = body.model_dump(exclude_unset=True)
        return app.state.repo.update_shot(project_id, shot_id, patch)

    @app.post("/api/projects/{project_id}/shots/apply")
    def apply_shot_prompts(project_id: str, body: ShotPromptsIn):
        patches = [item.model_dump(exclude_unset=True) for item in body.shots]
        return app.state.repo.apply_shot_patches(project_id, patches)

    @app.get("/api/projects/{project_id}/revisions")
    def revisions(project_id: str):
        return {"revisions": app.state.repo.list_revisions(project_id)}

    @app.post("/api/projects/{project_id}/revisions/{revision}/restore")
    def restore_revision(project_id: str, revision: str):
        return app.state.repo.restore_revision(project_id, revision)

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

    return app


# There is deliberately no module-level ``app``: building it at import time
# would create the projects directory (and read the config) as a side effect of
# running the tests. Start the service with uvicorn's factory flag instead:
#
#   uvicorn --factory gateway.main:create_app --host 127.0.0.1 --port 8780
