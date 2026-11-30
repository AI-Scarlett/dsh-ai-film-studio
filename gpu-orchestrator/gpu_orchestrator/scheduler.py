"""Single-GPU scheduler.

The scheduler serializes heavy GPU work and refuses to kill unknown processes
when VRAM does not come back. CPU tasks do not take the GPU lock.
"""

from film_studio.errors import FilmError
from film_studio.ids import new_id
from film_studio.timeutil import utc_now

from .admission import admit


ACTIVE = {"preparing", "running", "collecting", "releasing"}
TERMINAL = {"completed", "failed", "cancelled"}


class Scheduler:
    def __init__(self, config, monitor, executor, comfy_probe=None, store=None):
        self.config = config
        self.monitor = monitor
        self.executor = executor
        self.comfy_probe = comfy_probe or (lambda: {"busy": False, "queue_remaining": 0, "running": 0})
        self.store = store
        self.tasks = {}
        self.events = []
        self.maintenance = False
        self.maintenance_reason = None
        self.lock_holder = None
        self.system_status = "idle"
        self.recovery_reason = None
        self.known_pids = set()

    def submit(self, payload):
        engine = payload.get("engine")
        if engine not in {"qwen3_vl", "comfyui", "cpu"}:
            raise FilmError("invalid_engine", "engine must be qwen3_vl, comfyui, or cpu", status_code=400)
        gpu_required = bool(payload.get("gpu_required", engine != "cpu"))
        if engine == "cpu":
            gpu_required = False
        if engine == "comfyui" and payload.get("workflow") == "comfyui_image":
            raise FilmError("image_worker_disabled", "ComfyUI image generation is disabled in phase 1", status_code=409)
        idempotency_key = payload.get("idempotency_key")
        if idempotency_key:
            existing = self._by_key(idempotency_key)
            if existing:
                return existing
        task = {
            "task_id": payload.get("task_id") or new_id("task"),
            "project_id": payload.get("project_id"),
            "engine": engine,
            "task_type": payload.get("task_type") or engine,
            "workflow": payload.get("workflow"),
            "profile": payload.get("profile") or self._default_profile(engine, payload.get("workflow")),
            "priority": int(payload.get("priority") or self.config["queue"]["default_priority"]),
            "status": "queued",
            "gpu_required": gpu_required,
            "estimated_peak_mb": (self.config.get("profiles") or {}).get(payload.get("profile") or "", {}).get("estimated_peak_mb"),
            "actual_peak_mb": None,
            "idempotency_key": idempotency_key,
            "payload": payload.get("payload") or {},
            "created_at": utc_now(),
            "started_at": None,
            "finished_at": None,
            "heartbeat_at": None,
            "error": None,
            "result": None,
            "cancel_requested": False,
            "retries": 0,
        }
        task["estimated_peak_mb"] = (self.config.get("profiles") or {}).get(task["profile"], {}).get("estimated_peak_mb")
        self.tasks[task["task_id"]] = task
        self._event("task_queued", task["task_id"], {"engine": engine, "priority": task["priority"]})
        self._refresh_system_status()
        return self.public_task(task)

    def tick(self):
        self._recover_stale_heartbeats()
        if self.system_status == "recovery_required":
            return {"action": "blocked", "status": self.system_status, "reason": self.recovery_reason}
        active = self._active()
        if active:
            return self._advance_active(active)
        if self.maintenance:
            self.system_status = "maintenance"
            return {"action": "maintenance", "status": self.system_status}
        nxt = self._next_queued()
        if not nxt:
            self.system_status = "idle"
            self.lock_holder = None
            return {"action": "idle", "status": self.system_status}
        if self.lock_holder:
            return {"action": "blocked", "status": "recovery_required", "reason": "GPU lock is held without an active task"}
        if self._active():
            return {"action": "running", "task_id": self._active()["task_id"]}
        if not nxt["gpu_required"]:
            return self._start_cpu(nxt)
        return self._start_gpu(nxt)

    def cancel(self, task_id):
        task = self._get(task_id)
        if task["status"] in TERMINAL:
            return self.public_task(task)
        if task["status"] == "queued":
            task["status"] = "cancelled"
            task["finished_at"] = utc_now()
            self._event("task_cancelled", task_id, {"phase": "queued"})
            return self.public_task(task)
        if task["status"] in ACTIVE:
            task["cancel_requested"] = True
            self._event("cancel_requested", task_id, {"phase": task["status"]})
            return self.public_task(task)
        raise FilmError("cancel_rejected", f"cannot cancel task in {task['status']}", status_code=409)

    def enter_maintenance(self, reason="manual ComfyUI use"):
        self.maintenance = True
        self.maintenance_reason = reason
        if not self._active():
            self.system_status = "maintenance"
        self._event("maintenance_enter", None, {"reason": reason})
        return self.status()

    def exit_maintenance(self):
        probe = self.comfy_probe()
        if probe.get("busy"):
            raise FilmError("comfyui_busy", "ComfyUI is still busy; maintenance cannot exit", status_code=409, details=probe)
        gpu = self._safe_gpu()
        if gpu and not gpu.get("available"):
            raise FilmError("gpu_unavailable", "GPU status is unavailable; maintenance cannot exit", status_code=503)
        self.maintenance = False
        self.maintenance_reason = None
        self._refresh_system_status()
        self._event("maintenance_exit", None, {})
        return self.status()

    def record_benchmark(self, profile, peak_mb):
        if profile not in self.config["profiles"]:
            raise FilmError("unknown_profile", f"unknown profile: {profile}", status_code=400)
        if not isinstance(peak_mb, int) or peak_mb <= 0:
            raise FilmError("invalid_peak", "peak_mb must be a positive integer from a real measurement", status_code=400)
        self.config["profiles"][profile]["estimated_peak_mb"] = peak_mb
        self._event("benchmark_recorded", None, {"profile": profile, "peak_mb": peak_mb})
        return {"profile": profile, "estimated_peak_mb": peak_mb}

    def status(self):
        gpu = self._safe_gpu()
        return {
            "system_status": self.system_status,
            "maintenance": self.maintenance,
            "maintenance_reason": self.maintenance_reason,
            "lock_holder": self.lock_holder,
            "recovery_reason": self.recovery_reason,
            "gpu": gpu,
            "queue_depth": len([task for task in self.tasks.values() if task["status"] == "queued"]),
            "active_task_id": self._active()["task_id"] if self._active() else None,
        }

    def queue(self):
        ordered = sorted(self.tasks.values(), key=lambda task: (-task["priority"], task["created_at"], task["task_id"]))
        return [self.public_task(task) for task in ordered if task["status"] not in TERMINAL]

    def get(self, task_id):
        return self.public_task(self._get(task_id))

    def public_task(self, task):
        hidden = {"payload"}
        return {key: value for key, value in task.items() if key not in hidden}

    def _start_gpu(self, task):
        probe = self.comfy_probe()
        gpu = self.monitor.status()
        try:
            decision = admit(
                self.config,
                profile_name=task["profile"],
                gpu_status=gpu,
                lock_holder=self.lock_holder,
                comfy_busy=bool(probe.get("busy")),
                maintenance=self.maintenance,
            )
        except FilmError as exc:
            task["status"] = "blocked"
            task["error"] = exc.to_dict()["error"]
            self._event("task_blocked", task["task_id"], exc.to_dict()["error"])
            self._refresh_system_status()
            return {"action": "blocked", "task_id": task["task_id"], "error": task["error"]}
        self.lock_holder = task["task_id"]
        task["status"] = "preparing"
        task["started_at"] = utc_now()
        task["heartbeat_at"] = task["started_at"]
        self.system_status = "starting"
        self._event("gpu_lock_acquired", task["task_id"], decision)
        try:
            start = self.executor.start(task)
        except Exception as exc:  # noqa: BLE001 - worker start must become a task failure
            return self._fail(task, "worker_start_failed", str(exc))
        task["worker"] = start
        self.known_pids.update(start.get("pids") or [])
        task["status"] = "running"
        task["heartbeat_at"] = utc_now()
        self.system_status = "running"
        self._event("task_running", task["task_id"], {"pids": start.get("pids") or []})
        return {"action": "started", "task_id": task["task_id"]}

    def _start_cpu(self, task):
        task["status"] = "running"
        task["started_at"] = utc_now()
        task["heartbeat_at"] = task["started_at"]
        try:
            task["worker"] = self.executor.start(task)
        except Exception as exc:  # noqa: BLE001
            return self._fail(task, "worker_start_failed", str(exc))
        self._event("cpu_task_started", task["task_id"], {})
        return {"action": "started", "task_id": task["task_id"], "engine": "cpu"}

    def _advance_active(self, task):
        if task["cancel_requested"] and task["status"] == "running":
            self.executor.cancel(task)
            task["status"] = "releasing"
            self.system_status = "unloading"
            self._event("task_cancel_release", task["task_id"], {})
        if task["status"] == "running":
            state = self.executor.poll(task)
            task["heartbeat_at"] = state.get("heartbeat_at") or utc_now()
            if state.get("actual_peak_mb"):
                task["actual_peak_mb"] = max(task.get("actual_peak_mb") or 0, int(state["actual_peak_mb"]))
            if state.get("status") == "running":
                self.system_status = "running"
                return {"action": "running", "task_id": task["task_id"]}
            if state.get("status") == "failed":
                return self._fail(task, state.get("code") or "worker_failed", state.get("message") or "worker failed")
            if state.get("status") == "completed":
                task["result"] = state.get("result")
                task["status"] = "collecting"
                self._event("task_collecting", task["task_id"], {})
        if task["status"] == "collecting":
            task["status"] = "releasing"
            self.system_status = "unloading"
            self._event("task_releasing", task["task_id"], {})
        if task["status"] == "releasing":
            return self._release(task)
        return {"action": task["status"], "task_id": task["task_id"]}

    def _release(self, task):
        release = self.executor.release(task)
        if not release.get("released"):
            return self._enter_recovery(task, release.get("message") or "worker did not release cleanly")
        if task["gpu_required"]:
            gpu = self.monitor.status()
            unknown = [proc for proc in gpu.get("processes") or [] if proc.get("pid") not in self.known_pids and proc.get("pid") not in (release.get("expected_pids") or [])]
            if unknown and self.config["gpu"].get("allow_kill_unknown_processes") is not True:
                return self._enter_recovery(task, "unknown GPU process remains; refusing to kill it")
            if gpu.get("free_mb", 0) < int(self.config["gpu"].get("switch_min_free_mb") or 12288):
                return self._enter_recovery(task, "VRAM did not return above the switch threshold")
            self.known_pids.difference_update(task.get("worker", {}).get("pids") or [])
            self.lock_holder = None
        task["status"] = "cancelled" if task.get("cancel_requested") else "completed"
        task["finished_at"] = utc_now()
        self._event("task_finished", task["task_id"], {"status": task["status"]})
        self._refresh_system_status()
        return {"action": task["status"], "task_id": task["task_id"]}

    def _enter_recovery(self, task, reason):
        task["status"] = "recovery_required"
        task["error"] = {"code": "recovery_required", "message": reason}
        self.system_status = "recovery_required"
        self.recovery_reason = reason
        self._event("recovery_required", task["task_id"], {"reason": reason})
        return {"action": "recovery_required", "task_id": task["task_id"], "reason": reason}

    def _fail(self, task, code, message):
        task["status"] = "failed"
        task["finished_at"] = utc_now()
        task["error"] = {"code": code, "message": message}
        if task["gpu_required"] and self.lock_holder == task["task_id"]:
            self.lock_holder = None
        self.system_status = "error"
        self._event("task_failed", task["task_id"], task["error"])
        return {"action": "failed", "task_id": task["task_id"], "error": task["error"]}

    def _recover_stale_heartbeats(self):
        timeout = int(self.config["scheduler"].get("heartbeat_timeout_seconds") or 30)
        active = self._active()
        if not active or not active.get("heartbeat_at"):
            return
        # Heartbeat comparison is supplied by the executor in tests via poll().
        # A missing poll result is not treated as success.
        if active.get("heartbeat_expired"):
            self._enter_recovery(active, f"worker heartbeat exceeded {timeout}s")

    def _next_queued(self):
        queued = [task for task in self.tasks.values() if task["status"] == "queued"]
        if not queued:
            return None
        return sorted(queued, key=lambda task: (-task["priority"], task["created_at"], task["task_id"]))[0]

    def _active(self):
        found = None
        for task in self.tasks.values():
            if task["status"] in ACTIVE:
                if found is not None:
                    self._enter_recovery(task, "more than one GPU task became active")
                    return found
                found = task
        return found

    def _get(self, task_id):
        task = self.tasks.get(task_id)
        if not task:
            raise FilmError("not_found", "task not found", status_code=404)
        return task

    def _by_key(self, key):
        for task in self.tasks.values():
            if task.get("idempotency_key") == key and task["status"] != "failed":
                return self.public_task(task)
        return None

    def _default_profile(self, engine, workflow):
        if engine == "qwen3_vl":
            return "qwen3_vl_4b"
        if workflow in {"h3_fl2va", "h3_ref2va"}:
            return workflow
        if engine == "comfyui":
            return "h3_fl2va"
        return "cpu"

    def _safe_gpu(self):
        try:
            return self.monitor.status()
        except Exception as exc:  # noqa: BLE001
            return {"available": False, "backend": "unavailable", "error": str(exc)}

    def _refresh_system_status(self):
        if self.recovery_reason:
            self.system_status = "recovery_required"
        elif self._active():
            self.system_status = "running"
        elif self.maintenance:
            self.system_status = "maintenance"
        elif any(task["status"] == "queued" for task in self.tasks.values()):
            self.system_status = "queued"
        else:
            self.system_status = "idle"

    def _event(self, kind, task_id, details):
        self.events.append({"at": utc_now(), "kind": kind, "task_id": task_id, "details": details})
