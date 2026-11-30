from __future__ import annotations
from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from typing import Optional

from pydantic import BaseModel, Field

from film_studio.config import load_config
from film_studio.errors import FilmError

from .executor import DryRunExecutor, SubprocessExecutor
from .gpu_monitor import FakeGpuMonitor, NvmlMonitor
from .scheduler import Scheduler
from .store import JsonTaskStore


class TaskIn(BaseModel):
    task_type: str
    engine: str
    project_id: Optional[str] = None
    workflow: Optional[str] = None
    profile: Optional[str] = None
    priority: int = 5
    gpu_required: Optional[bool] = None
    timeout: int = 7200
    idempotency_key: Optional[str] = None
    payload: dict = Field(default_factory=dict)


class MaintenanceIn(BaseModel):
    reason: str = "manual ComfyUI use"


class BenchmarkIn(BaseModel):
    profile: str
    peak_mb: int


def create_app(config=None, scheduler=None):
    state = {"config": config or load_config(os.environ.get("FILM_STUDIO_CONFIG"))}

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if scheduler is None:
            app.state.scheduler = build_scheduler(state["config"])
        else:
            app.state.scheduler = scheduler
        yield

    app = FastAPI(title="DSH Film GPU Orchestrator", version="0.1.0", lifespan=lifespan)
    app.state.scheduler = scheduler

    @app.exception_handler(FilmError)
    async def film_error(_request: Request, exc: FilmError):
        return JSONResponse(status_code=exc.status_code, content=exc.to_dict())

    @app.get("/health")
    def health():
        return {"ok": True, "service": "gpu-orchestrator"}

    @app.post("/api/gpu/tasks")
    def submit(body: TaskIn):
        payload = body.model_dump()
        if body.gpu_required is None:
            payload.pop("gpu_required")
        return _scheduler(app).submit(payload)

    @app.get("/api/gpu/tasks/{task_id}")
    def get_task(task_id: str):
        return _scheduler(app).get(task_id)

    @app.get("/api/gpu/queue")
    def queue():
        return {"tasks": _scheduler(app).queue()}

    @app.get("/api/gpu/status")
    def status():
        return _scheduler(app).status()

    @app.post("/api/gpu/tasks/{task_id}/cancel")
    def cancel(task_id: str):
        return _scheduler(app).cancel(task_id)

    @app.post("/api/gpu/maintenance")
    def maintenance(body: MaintenanceIn):
        return _scheduler(app).enter_maintenance(body.reason)

    @app.post("/api/gpu/maintenance/exit")
    def exit_maintenance():
        return _scheduler(app).exit_maintenance()

    @app.post("/api/gpu/benchmarks")
    def benchmark(body: BenchmarkIn):
        return _scheduler(app).record_benchmark(body.profile, body.peak_mb)

    @app.post("/api/gpu/tick")
    def tick():
        return _scheduler(app).tick()

    return app


def _scheduler(app):
    if app.state.scheduler is None:
        raise FilmError("not_ready", "scheduler is not initialized", status_code=503)
    return app.state.scheduler


def build_scheduler(config, *, fake_gpu=False, executor=None, comfy_probe=None):
    if fake_gpu or os.environ.get("FILM_STUDIO_FAKE_GPU") == "1":
        monitor = FakeGpuMonitor()
    else:
        monitor = NvmlMonitor(config["gpu"]["index"])
    if executor is None:
        if os.environ.get("FILM_STUDIO_DRY_RUN") == "1":
            executor = DryRunExecutor()
        else:
            executor = SubprocessExecutor(config)
    journal = Path(config["paths"]["log_root"]) / "gpu-tasks.json"
    store = JsonTaskStore(journal)
    sched = Scheduler(config, monitor, executor, comfy_probe=comfy_probe, store=store)
    try:
        store.load(sched)
    except OSError:
        pass
    return sched


app = create_app()
