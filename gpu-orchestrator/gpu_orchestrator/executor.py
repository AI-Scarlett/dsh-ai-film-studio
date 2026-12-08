"""Worker execution boundary.

The default executor does not launch Qwen or ComfyUI. It returns a blocked
worker until the Ubuntu inventory fills ``script_ai_command`` / workflow files.
Tests inject a scripted executor.

``SubprocessExecutor`` supports placeholders in the configured argv, which is
how a task's video, output directory, and shot fields reach the model program:

    script_ai_command:
      - /opt/film-studio/script-ai/.venv/bin/python
      - run.py
      - --video
      - "{video}"
      - --output
      - "{output_dir}"

Unknown placeholders fail loudly instead of launching the wrong command.
"""

import re
import shlex
import subprocess
from pathlib import Path

from film_studio.errors import FilmError
from film_studio.timeutil import utc_now

PLACEHOLDER = re.compile(r"\{([A-Za-z_][A-Za-z0-9_]*)\}")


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
        self.outputs = {}

    def start(self, task):
        command = self._command(task)
        if not command:
            raise FilmError("worker_unconfigured", "worker command is not configured; complete P0 inventory first", status_code=409)
        if not isinstance(command, list) or not all(isinstance(part, str) and part for part in command):
            raise FilmError("invalid_command", "worker command must be an argv list", status_code=500)
        output_dir = self.output_dir(task)
        output_dir.mkdir(parents=True, exist_ok=True)
        self.outputs[task["task_id"]] = str(output_dir)
        proc = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        self.procs[task["task_id"]] = proc
        return {
            "mode": "subprocess",
            "pids": [proc.pid],
            "argv": command,
            "output_dir": str(output_dir),
            "started_at": utc_now(),
        }

    def poll(self, task):
        proc = self.procs.get(task["task_id"])
        if proc is None:
            return {"status": "failed", "code": "missing_process", "message": "worker process is missing"}
        code = proc.poll()
        if code is None:
            return {"status": "running", "heartbeat_at": utc_now()}
        stdout, stderr = proc.communicate()
        output_dir = self.outputs.get(task["task_id"])
        if code != 0:
            return {"status": "failed", "code": "worker_exit", "message": (stderr or stdout or f"exit {code}")[:2000]}
        return {
            "status": "completed",
            "result": {
                "exit_code": 0,
                "stdout_tail": (stdout or "")[-2000:],
                "output_dir": output_dir,
                "analysis_path": _analysis_path(output_dir),
            },
            "heartbeat_at": utc_now(),
        }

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

    def output_dir(self, task):
        """Per-task directory the worker writes its report or render into."""
        payload = task.get("payload") or {}
        if payload.get("output_dir"):
            return Path(payload["output_dir"]).expanduser()
        kind = "analysis" if task["engine"] == "qwen3_vl" else "renders"
        root = Path(self.config["paths"].get("data_root") or ".")
        return root / kind / (task.get("project_id") or "unassigned") / task["task_id"]

    def _command(self, task):
        payload = task.get("payload") or {}
        if payload.get("argv"):
            return list(payload["argv"])
        if task["engine"] == "qwen3_vl":
            template = list(self.config["paths"].get("script_ai_command") or [])
        elif task.get("workflow"):
            profile = (self.config.get("profiles") or {}).get(task["workflow"]) or {}
            template = list(profile.get("command") or [])
        else:
            template = []
        if not template:
            return []
        values = self._template_values(task)
        try:
            return [PLACEHOLDER.sub(lambda match: values[match.group(1)], part) for part in template]
        except KeyError as exc:
            raise FilmError(
                "invalid_command_template",
                f"unknown placeholder {{{exc.args[0]}}} in the worker command",
                status_code=500,
            ) from exc

    def _template_values(self, task):
        payload = task.get("payload") or {}
        output_dir = str(self.output_dir(task))
        return {
            "video": str(payload.get("video_path") or ""),
            "video_path": str(payload.get("video_path") or ""),
            "output": output_dir,
            "output_dir": output_dir,
            "project_id": str(task.get("project_id") or ""),
            "task_id": str(task["task_id"]),
            "shot_id": str(payload.get("shot_id") or ""),
            "workflow": str(task.get("workflow") or ""),
            "seed": "" if payload.get("seed") is None else str(payload.get("seed")),
            "prompt": str(payload.get("prompt") or ""),
        }


class RoutedExecutor:
    """Dispatch each task to the executor that owns its engine."""

    def __init__(self, workers, *, default=None):
        self.workers = dict(workers)
        self.default = default

    def _worker(self, task):
        worker = self.workers.get(task.get("engine")) or self.default
        if worker is None:
            raise FilmError("worker_unconfigured", f"no worker for engine {task.get('engine')}", status_code=409)
        return worker

    def prepare(self, task):
        """Let the other workers release shared GPU memory before this task."""
        for engine, worker in self.workers.items():
            if engine == task.get("engine"):
                continue
            hook = getattr(worker, "prepare_for", None)
            if hook is not None:
                hook(task)

    def start(self, task):
        return self._worker(task).start(task)

    def poll(self, task):
        return self._worker(task).poll(task)

    def cancel(self, task):
        return self._worker(task).cancel(task)

    def release(self, task):
        return self._worker(task).release(task)


def _analysis_path(output_dir):
    if not output_dir:
        return None
    candidate = Path(output_dir) / "analysis.json"
    return str(candidate) if candidate.is_file() else None


def parse_command(text):
    """Inventory helper. Operators paste a command; we store argv, not a shell string."""
    return shlex.split(text)


def command_exists(argv):
    return bool(argv) and Path(argv[0]).exists()
