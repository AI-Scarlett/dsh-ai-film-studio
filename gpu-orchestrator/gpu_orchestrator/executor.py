"""Worker execution boundary.

The default executor does not launch Qwen or ComfyUI. It returns a blocked
worker until the Ubuntu inventory fills script_ai_command / workflow files.
Tests inject a scripted executor.
"""

import shlex
import subprocess
from pathlib import Path

from film_studio.errors import FilmError
from film_studio.timeutil import utc_now


class DryRunExecutor:
    def start(self, task):
        return {
            "mode": "dry_run",
            "pids": [],
            "started_at": utc_now(),
            "note": "No real worker is launched until Ubuntu inventory supplies a command.",
        }

    def poll(self, task):
        return {"status": "completed", "result": {"dry_run": True, "task_id": task["task_id"]}, "heartbeat_at": utc_now()}

    def cancel(self, task):
        return {"cancelled": True}

    def release(self, task):
        return {"released": True, "expected_pids": []}


class SubprocessExecutor:
    """Runs only the configured command list. Never builds a shell string."""

    def __init__(self, config):
        self.config = config
        self.procs = {}

    def start(self, task):
        command = self._command(task)
        if not command:
            raise FilmError("worker_unconfigured", "worker command is not configured; complete P0 inventory first", status_code=409)
        if not isinstance(command, list) or not all(isinstance(part, str) and part for part in command):
            raise FilmError("invalid_command", "worker command must be an argv list", status_code=500)
        proc = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        self.procs[task["task_id"]] = proc
        return {"mode": "subprocess", "pids": [proc.pid], "argv": command, "started_at": utc_now()}

    def poll(self, task):
        proc = self.procs.get(task["task_id"])
        if proc is None:
            return {"status": "failed", "code": "missing_process", "message": "worker process is missing"}
        code = proc.poll()
        if code is None:
            return {"status": "running", "heartbeat_at": utc_now()}
        stdout, stderr = proc.communicate()
        if code != 0:
            return {"status": "failed", "code": "worker_exit", "message": (stderr or stdout or f"exit {code}")[:2000]}
        return {"status": "completed", "result": {"exit_code": 0, "stdout_tail": (stdout or "")[-2000:]}, "heartbeat_at": utc_now()}

    def cancel(self, task):
        proc = self.procs.get(task["task_id"])
        if proc and proc.poll() is None:
            proc.terminate()
        return {"cancelled": True}

    def release(self, task):
        proc = self.procs.get(task["task_id"])
        if proc and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=int(self.config["scheduler"].get("model_unload_timeout_seconds") or 120))
            except subprocess.TimeoutExpired:
                return {"released": False, "message": "worker did not exit before unload timeout; not killing unknown processes"}
        return {"released": True, "expected_pids": []}

    def _command(self, task):
        payload = task.get("payload") or {}
        if payload.get("argv"):
            return list(payload["argv"])
        if task["engine"] == "qwen3_vl":
            return list(self.config["paths"].get("script_ai_command") or [])
        return []


def parse_command(text):
    """Inventory helper. Operators paste a command; we store argv, not a shell string."""
    return shlex.split(text)


def command_exists(argv):
    return bool(argv) and Path(argv[0]).exists()
