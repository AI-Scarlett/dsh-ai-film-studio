import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "shared"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from film_studio.config import load_config

from gpu_orchestrator.gpu_monitor import FakeGpuMonitor
from gpu_orchestrator.scheduler import Scheduler


class ScriptedExecutor:
    def __init__(self, script):
        self.script = list(script)
        self.started = []
        self.released = []

    def start(self, task):
        self.started.append(task["task_id"])
        return {"pids": [4100 + len(self.started)]}

    def poll(self, task):
        status = self.script.pop(0)
        if status == "running":
            return {"status": "running"}
        if status == "fail":
            return {"status": "failed", "code": "boom", "message": "worker failed"}
        return {"status": "completed", "result": {"ok": True}, "actual_peak_mb": 9000}

    def cancel(self, task):
        return {"cancelled": True}

    def release(self, task):
        self.released.append(task["task_id"])
        return {"released": True, "expected_pids": []}


def config():
    cfg = load_config()
    cfg["profiles"]["qwen3_vl_4b"]["estimated_peak_mb"] = 8000
    cfg["profiles"]["h3_fl2va"]["estimated_peak_mb"] = 11000
    cfg["gpu"]["switch_min_free_mb"] = 12000
    return cfg


def test_qwen_and_h3_cannot_run_together():
    monitor = FakeGpuMonitor({"free_mb": 15000, "used_mb": 1384})
    executor = ScriptedExecutor(["running", "completed", "running", "completed"])
    sched = Scheduler(config(), monitor, executor, comfy_probe=lambda: {"busy": False})
    first = sched.submit({"engine": "qwen3_vl", "task_type": "video_analysis", "priority": 6})
    second = sched.submit({"engine": "comfyui", "workflow": "h3_fl2va", "task_type": "video_generation", "priority": 10})
    started = sched.tick()
    assert started["action"] == "started"
    assert started["task_id"] == second["task_id"]
    assert sched.tick()["action"] == "running"
    assert sched.get(first["task_id"])["status"] == "queued"
    assert sched.lock_holder == second["task_id"]
    monitor.set_status(free_mb=14000, processes=[])
    assert sched.tick()["action"] == "completed"
    assert sched.lock_holder is None
    assert sched.tick()["task_id"] == first["task_id"]


def test_null_peak_blocks_admission():
    cfg = config()
    cfg["profiles"]["qwen3_vl_4b"]["estimated_peak_mb"] = None
    sched = Scheduler(cfg, FakeGpuMonitor(), ScriptedExecutor(["completed"]))
    task = sched.submit({"engine": "qwen3_vl", "task_type": "video_analysis"})
    result = sched.tick()
    assert result["action"] == "blocked"
    assert sched.get(task["task_id"])["error"]["code"] == "peak_unmeasured"


def test_unreleased_vram_does_not_kill_unknown_process():
    monitor = FakeGpuMonitor({"free_mb": 15000, "processes": []})
    sched = Scheduler(config(), monitor, ScriptedExecutor(["completed"]), comfy_probe=lambda: {"busy": False})
    sched.submit({"engine": "qwen3_vl", "task_type": "video_analysis"})
    sched.tick()
    monitor.set_status(free_mb=4000, processes=[{"pid": 999, "used_mb": 12000}])
    result = sched.tick()
    assert result["action"] == "recovery_required"
    assert sched.status()["system_status"] == "recovery_required"
    assert "kill" not in result["reason"] or "refusing" in result["reason"]


def test_maintenance_pauses_queue():
    sched = Scheduler(config(), FakeGpuMonitor(), ScriptedExecutor(["completed"]))
    sched.enter_maintenance("manual")
    sched.submit({"engine": "comfyui", "workflow": "h3_fl2va", "task_type": "video_generation"})
    assert sched.tick()["action"] == "maintenance"


def test_image_worker_disabled():
    sched = Scheduler(config(), FakeGpuMonitor(), ScriptedExecutor([]))
    try:
        sched.submit({"engine": "comfyui", "workflow": "comfyui_image", "task_type": "image"})
    except Exception as exc:
        assert exc.code == "image_worker_disabled"
    else:
        raise AssertionError("image worker should be disabled")


def test_declared_gpu_service_is_not_treated_as_a_leak():
    cfg = config()
    cfg["gpu"]["allowed_gpu_processes"] = [{"pid": 999}]
    monitor = FakeGpuMonitor({"free_mb": 15000, "processes": []})
    sched = Scheduler(cfg, monitor, ScriptedExecutor(["completed"]), comfy_probe=lambda: {"busy": False})
    sched.submit({"engine": "qwen3_vl", "task_type": "video_analysis"})
    assert sched.tick()["action"] == "started"
    monitor.set_status(free_mb=15000, processes=[{"pid": 999, "used_mb": 300}])
    assert sched.tick()["action"] == "completed"


def test_allowed_service_vram_does_not_force_recovery():
    cfg = config()
    cfg["gpu"]["allowed_gpu_processes"] = [{"pid": 999}]
    cfg["gpu"]["post_release_wait_seconds"] = 0
    monitor = FakeGpuMonitor({"free_mb": 15000, "processes": []})
    sched = Scheduler(cfg, monitor, ScriptedExecutor(["completed"]), comfy_probe=lambda: {"busy": False})
    sched.submit({"engine": "qwen3_vl", "task_type": "video_analysis"})
    assert sched.tick()["action"] == "started"
    # The operator service keeps 4000 MB, so raw free memory sits below the
    # switch threshold even though this task's own worker released everything.
    monitor.set_status(free_mb=9000, processes=[{"pid": 999, "used_mb": 4000}])
    assert sched.tick()["action"] == "completed"


def test_vram_below_threshold_still_forces_recovery():
    cfg = config()
    cfg["gpu"]["allowed_gpu_processes"] = [{"pid": 999}]
    cfg["gpu"]["post_release_wait_seconds"] = 0
    monitor = FakeGpuMonitor({"free_mb": 15000, "processes": []})
    sched = Scheduler(cfg, monitor, ScriptedExecutor(["completed"]), comfy_probe=lambda: {"busy": False})
    sched.submit({"engine": "qwen3_vl", "task_type": "video_analysis"})
    assert sched.tick()["action"] == "started"
    # The declared service holds nothing, yet free memory is still under the
    # switch threshold: the worker's memory did not come back.
    monitor.set_status(free_mb=9000, processes=[{"pid": 999, "used_mb": 0}])
    result = sched.tick()
    assert result["action"] == "recovery_required"
    assert "VRAM" in result["reason"]


def test_desktop_graphics_process_is_not_a_leak():
    monitor = FakeGpuMonitor({"free_mb": 15000, "processes": []})
    sched = Scheduler(config(), monitor, ScriptedExecutor(["completed"]), comfy_probe=lambda: {"busy": False})
    sched.submit({"engine": "qwen3_vl", "task_type": "video_analysis"})
    assert sched.tick()["action"] == "started"
    monitor.set_status(
        free_mb=15000,
        processes=[{"pid": 777, "used_mb": 200, "kind": "nvmlDeviceGetGraphicsRunningProcesses"}],
    )
    assert sched.tick()["action"] == "completed"


def test_operator_can_clear_recovery():
    monitor = FakeGpuMonitor({"free_mb": 15000, "processes": []})
    sched = Scheduler(config(), monitor, ScriptedExecutor(["completed"]), comfy_probe=lambda: {"busy": False})
    sched.submit({"engine": "qwen3_vl", "task_type": "video_analysis"})
    sched.tick()
    monitor.set_status(free_mb=4000, processes=[{"pid": 999, "used_mb": 12000}])
    assert sched.tick()["action"] == "recovery_required"
    status = sched.clear_recovery("freed by hand")
    assert status["system_status"] == "idle"
    assert status["recovery_reason"] is None
    assert status["lock_holder"] is None


