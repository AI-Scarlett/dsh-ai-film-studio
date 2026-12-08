from __future__ import annotations
import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from typing import Optional

from pydantic import BaseModel, Field

from film_studio.auth import check_bearer
from film_studio.config import load_config
from film_studio.errors import FilmError

from .executor import DryRunExecutor, RoutedExecutor, SubprocessExecutor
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
        app.state.tick_lock = asyncio.Lock()
        stop = asyncio.Event()

        async def ticker():
            interval = float(state["config"]["scheduler"].get("tick_interval_seconds") or 2)
            while not stop.is_set():
                async with app.state.tick_lock:
                    try:
                        await asyncio.to_thread(app.state.scheduler.tick)
                    except Exception:  # noqa: BLE001 - a bad tick must not stop the loop
                        logging.getLogger("film-studio.orchestrator").exception("scheduler tick failed")
                try:
                    await asyncio.wait_for(stop.wait(), timeout=interval)
                except asyncio.TimeoutError:
                    pass

        worker = None
        if os.environ.get("FILM_STUDIO_DISABLE_TICKER") != "1":
            worker = asyncio.create_task(ticker())
        try:
            yield
        finally:
            stop.set()
            if worker is not None:
                await worker

    app = FastAPI(title="DSH Film GPU Orchestrator", version="0.1.0", lifespan=lifespan)
    app.state.scheduler = scheduler

    @app.exception_handler(FilmError)
    async def film_error(_request: Request, exc: FilmError):
        return JSONResponse(status_code=exc.status_code, content=exc.to_dict())

    # The orchestrator schedules real GPU work, so it authenticates every
    # request once it can be reached from another machine. /health stays open
    # for load balancers and the connectivity checker. Set
    # FILM_STUDIO_ALLOW_INSECURE_LOCAL=1 only on a loopback-only machine.
    @app.middleware("http")
    async def authenticate(request: Request, call_next):
        if request.url.path != "/health":
            token_env = state["config"]["service"].get("orchestrator_token_env") or "FILM_STUDIO_ORCHESTRATOR_TOKEN"
            try:
                check_bearer(request.headers, token_env=token_env)
            except FilmError as exc:
                return JSONResponse(status_code=exc.status_code, content=exc.to_dict())
        return await call_next(request)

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

    @app.post("/api/gpu/recovery/reset")
    def reset_recovery(reason: str = "operator reset"):
        return _scheduler(app).clear_recovery(reason)

    @app.post("/api/gpu/benchmarks")
    def benchmark(body: BenchmarkIn):
        return _scheduler(app).record_benchmark(body.profile, body.peak_mb)

    @app.post("/api/gpu/tick")
    async def tick():
        async with app.state.tick_lock:
            return await asyncio.to_thread(_scheduler(app).tick)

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
            executor = build_executor(config)
    if comfy_probe is None:
        comfy_probe = build_comfy_probe(config)
    journal = Path(config["paths"]["log_root"]) / "gpu-tasks.json"
    store = JsonTaskStore(journal)
    sched = Scheduler(config, monitor, executor, comfy_probe=comfy_probe, store=store)
    try:
        store.load(sched)
    except OSError:
        pass
    return sched


def build_executor(config):
    """Route Qwen analysis to a worker process and H3 renders to ComfyUI."""
    from .comfy_executor import ComfyUIExecutor

    subprocess_worker = SubprocessExecutor(config)
    return RoutedExecutor(
        {
            "qwen3_vl": subprocess_worker,
            "comfyui": ComfyUIExecutor(config),
            "cpu": subprocess_worker,
        }
    )


def build_comfy_probe(config):
    """Report the ComfyUI queue so admissions and maintenance see real work.

    A probe failure returns ``busy`` false with the error attached instead of
    blocking the queue: ComfyUI being unreachable is reported by the task
    itself, and the VRAM admission check still guards the GPU.
    """

    def probe():
        try:
            from comfyui_adapter.client import ComfyUIClient

            return ComfyUIClient.from_config(config).queue()
        except Exception as exc:  # noqa: BLE001 - a broken probe must not break scheduling
            return {"busy": False, "error": str(exc)}

    return probe


app = create_app()
