"""Gateway -> GPU orchestrator clients.

``LocalOrchestratorClient`` is the in-memory stub used by tests. It never
schedules anything and must not be used for real work.

``HttpOrchestratorClient`` calls the real orchestrator API over HTTP. It is
what makes a split deployment possible (gateway on one machine, GPU
scheduler + models on the Ubuntu GPU machine) and what fixes the gateway's
GPU endpoints on a single-machine deployment: with ``orchestrator.mode:
local`` every ``/api/gpu/*`` call goes to the stub, so queued tasks are never
scheduled at all.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request

from film_studio.auth import is_local_host, resolve_secret
from film_studio.errors import FilmError
from film_studio.ids import new_id


class LocalOrchestratorClient:
    def __init__(self):
        self.tasks = {}

    def submit(self, payload):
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

    def reset_recovery(self, reason="operator reset"):
        return {"maintenance": False, "recovery_reason": None, "reason": reason}


class HttpOrchestratorClient:
    """Minimal client for the orchestrator HTTP API.

    The token comes from an environment variable (or ``<VAR>_FILE``) on every
    request, so a rotated token does not require a restart. Remote base URLs
    without a token are rejected instead of silently sending unauthenticated
    scheduling commands over the LAN.
    """

    def __init__(self, base_url, *, token_env=None, timeout=30, opener=None, environ=None):
        self.base_url = (base_url or "").rstrip("/")
        if self.base_url and not self.base_url.startswith(("http://", "https://")):
            raise FilmError(
                "invalid_orchestrator_url",
                "orchestrator.url must start with http:// or https://",
                status_code=500,
                details={"url": self.base_url},
            )
        self.token_env = token_env
        self.timeout = timeout
        self.opener = opener or urllib.request.urlopen
        self.environ = environ
        self.remote = bool(self.base_url) and not self._is_local(self.base_url)

    def submit(self, payload):
        return self._request("POST", "/api/gpu/tasks", payload)

    def get(self, task_id):
        return self._request("GET", f"/api/gpu/tasks/{urllib.parse.quote(str(task_id), safe='')}")

    def queue(self):
        return self._request("GET", "/api/gpu/queue")

    def status(self):
        return self._request("GET", "/api/gpu/status")

    def cancel(self, task_id):
        return self._request("POST", f"/api/gpu/tasks/{urllib.parse.quote(str(task_id), safe='')}/cancel")

    def enter_maintenance(self, reason):
        return self._request("POST", "/api/gpu/maintenance", {"reason": reason})

    def exit_maintenance(self):
        return self._request("POST", "/api/gpu/maintenance/exit")

    def reset_recovery(self, reason="operator reset"):
        return self._request("POST", f"/api/gpu/recovery/reset?reason={urllib.parse.quote(reason)}")

    def health(self):
        return self._request("GET", "/health")

    def _request(self, method, path, payload=None):
        if not self.base_url:
            raise FilmError("orchestrator_unconfigured", "orchestrator URL is empty", status_code=503)
        token = resolve_secret(self.token_env, self.environ) if self.token_env else None
        if self.remote and not token:
            raise FilmError(
                "orchestrator_token_missing",
                f"refusing to call a remote orchestrator without {self.token_env or 'a token'}",
                status_code=503,
            )
        data = None
        headers = {"Accept": "application/json"}
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if token:
            headers["Authorization"] = f"Bearer {token}"
        request = urllib.request.Request(self.base_url + path, data=data, headers=headers, method=method)
        try:
            with self.opener(request, timeout=self.timeout) as response:
                body = response.read().decode("utf-8")
        except urllib.error.HTTPError as exc:
            raise self._http_error(exc) from exc
        except Exception as exc:  # noqa: BLE001 - network failures become a typed error
            raise FilmError(
                "orchestrator_unreachable",
                f"{self.base_url}: {exc}",
                status_code=503,
                details={"base_url": self.base_url},
            ) from exc
        if not body:
            return {}
        try:
            return json.loads(body)
        except json.JSONDecodeError as exc:
            raise FilmError("orchestrator_bad_response", "orchestrator returned non-JSON", status_code=502) from exc

    @staticmethod
    def _is_local(base_url):
        try:
            host = urllib.parse.urlsplit(base_url).hostname
        except ValueError:
            return False
        return is_local_host(host)

    @staticmethod
    def _http_error(exc):
        raw = ""
        try:
            raw = exc.read().decode("utf-8", errors="replace")
        except Exception:  # noqa: BLE001
            raw = ""
        code, message, details = "orchestrator_http_error", f"orchestrator returned HTTP {exc.code}", {}
        try:
            parsed = json.loads(raw) if raw else {}
            error = parsed.get("error") or {}
            code = error.get("code") or code
            message = error.get("message") or message
            details = error.get("details") or {}
        except json.JSONDecodeError:
            message = raw[:2000] or message
        return FilmError(code, message, status_code=exc.code, details=details)


def build_gpu_client(config, environ=None):
    """Return the configured orchestrator client.

    ``orchestrator.mode`` is authoritative. ``http`` requires a URL; ``local``
    keeps the stub so tests and offline demos stay deterministic.
    """
    settings = config.get("orchestrator") or {}
    mode = (settings.get("mode") or "local").strip().lower()
    if mode == "local":
        return LocalOrchestratorClient()
    if mode != "http":
        raise FilmError("invalid_orchestrator_mode", f"unknown orchestrator mode: {mode}", status_code=500)
    url = settings.get("url")
    if not url:
        raise FilmError("orchestrator_unconfigured", "orchestrator.url is required for http mode", status_code=500)
    return HttpOrchestratorClient(
        url,
        token_env=config["service"].get("orchestrator_token_env"),
        timeout=settings.get("timeout_seconds") or 30,
        environ=environ,
    )
