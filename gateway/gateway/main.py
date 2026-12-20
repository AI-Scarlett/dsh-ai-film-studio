from __future__ import annotations
import json
import os
import re
import uuid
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

MAX_UPLOAD_BYTES = 200 * 1024 * 1024
ALLOWED_UPLOAD_EXTENSIONS = {
    ".json", ".md", ".txt", ".png", ".jpg", ".jpeg", ".webp",
}


class ProjectIn(BaseModel):
    name: str
    brief: str = ""
    world_defaults: Optional[dict] = None


class ProjectPatch(BaseModel):
    name: Optional[str] = None
    brief: Optional[str] = None
    narrative: Optional[dict] = None
    world_defaults: Optional[dict] = None
    story_development: Optional[dict] = None
    director_plan: Optional[dict] = None
    camera_plan: Optional[dict] = None
    performance_plan: Optional[dict] = None
    storyboard_meta: Optional[dict] = None
    constraint_audit: Optional[dict] = None
    storyboard_frame_images: Optional[list] = None


class ScreenplayIn(BaseModel):
    title: str
    body: str
    author: str = "user"
    asset_bible: Optional[dict] = None
    revision_request: bool = False


class CollectionIn(BaseModel):
    items: list = Field(default_factory=list)


class StoryboardIn(BaseModel):
    title: str
    shot_ids: list = Field(default_factory=list)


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
    screenplay_version: Optional[int] = None
    score_report: Optional[dict] = None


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
        return app.state.repo.create_project(body.name, brief=body.brief, world_defaults=body.world_defaults)

    @app.get("/api/projects")
    def list_projects():
        return {"projects": app.state.repo.list_projects()}

    @app.get("/api/projects/{project_id}")
    def get_project(project_id: str):
        return app.state.repo.get(project_id)

    @app.put("/api/projects/{project_id}")
    def update_project(project_id: str, body: ProjectPatch):
        return app.state.repo.update_project(
            project_id,
            name=body.name,
            brief=body.brief,
            narrative=body.narrative,
            world_defaults=body.world_defaults,
            story_development=body.story_development,
            director_plan=body.director_plan,
            camera_plan=body.camera_plan,
            performance_plan=body.performance_plan,
            storyboard_meta=body.storyboard_meta,
            constraint_audit=body.constraint_audit,
            storyboard_frame_images=body.storyboard_frame_images,
        )

    @app.post("/api/projects/{project_id}/assets/upload")
    async def upload_asset(project_id: str, request: Request, kind: str = "image", filename: str = "upload.bin"):
        """Stream raw bytes from another machine into the ingest directory.

        A browser or the DSH plugin may run on a different host than the
        gateway, where a local file ``path`` is meaningless. The body is
        streamed to ``paths.ingest_root`` and registered as a normal asset, so
        later screenplay and breakdown calls can reference one server-side path.
        """
        if request.headers.get("content-length") == "0":
            raise FilmError("empty_upload", "request body is empty", status_code=400)
        app.state.repo.get(project_id)
        original_name = Path(str(filename or "upload.bin")).name
        safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", original_name)[:120] or "upload.bin"
        extension = Path(safe_name).suffix.lower()
        if extension not in ALLOWED_UPLOAD_EXTENSIONS:
            raise FilmError("unsupported_upload", "file extension is not accepted", status_code=400)
        root = Path(app.state.config["paths"]["ingest_root"]).resolve()
        target_dir = (root / project_id).resolve()
        if root not in target_dir.parents:
            raise FilmError("invalid_target_dir", "target_dir escapes upload root", status_code=400)
        target_dir.mkdir(parents=True, exist_ok=True)
        target = target_dir / f"{new_id('upload')}-{safe_name}"
        try:
            configured_mb = int(app.state.config["paths"].get("max_upload_mb", 200))
        except (TypeError, ValueError):
            configured_mb = 200
        limit_bytes = min(MAX_UPLOAD_BYTES, max(1, configured_mb) * 1024 * 1024)
        content_length = request.headers.get("content-length")
        if content_length and content_length.isdigit() and int(content_length) > limit_bytes:
            raise FilmError("upload_too_large", f"upload exceeds {limit_bytes} bytes", status_code=413)
        size = 0
        temporary = target.with_suffix(target.suffix + ".part")
        try:
            with temporary.open("xb") as handle:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > limit_bytes:
                        raise FilmError("upload_too_large", f"upload exceeds {limit_bytes} bytes", status_code=413)
                    handle.write(chunk)
            if size == 0:
                raise FilmError("empty_upload", "request body is empty", status_code=400)
            temporary.replace(target)
        except Exception:
            temporary.unlink(missing_ok=True)
            raise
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
            asset_bible=body.asset_bible,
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
        return app.state.repo.review(project_id, target_type=body.target_type, target_id=body.target_id, decision=body.decision, reviewer=body.reviewer, notes=body.notes, screenplay_version=body.screenplay_version, score_report=body.score_report)

    @app.post("/api/projects/{project_id}/skip")
    def skip(project_id: str, body: SkipIn):
        return app.state.repo.skip_stage(project_id, body.stage, body.reason)

    @app.post("/api/projects/{project_id}/export")
    def export_project(project_id: str):
        project = app.state.repo.get(project_id)
        destination = Path(app.state.config["paths"]["data_root"]) / "exports" / project_id
        destination.mkdir(parents=True, exist_ok=True)
        target = destination / "project.json"
        tmp = target.with_name(f"project.{uuid.uuid4().hex}.tmp")
        tmp.write_text(json.dumps(project, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(target)
        return app.state.repo.record_export(project_id, {"path": str(target), "status": "raw_export"})

    @app.post("/api/agent/authorize")
    def agent_authorize(body: PermissionIn):
        return authorize(body.action, actor=body.actor, confirmed=body.confirmed, project_permission=body.project_permission)

    return app


# There is deliberately no module-level ``app``: building it at import time
# would create the projects directory (and read the config) as a side effect of
# running the tests. Start the service with uvicorn's factory flag instead:
#
#   uvicorn --factory gateway.main:create_app --host 127.0.0.1 --port 8780
