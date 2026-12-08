"""ComfyUI HTTP client.

The client speaks the documented queue endpoints and records prompt IDs. It
does not install nodes, update ComfyUI, or rewrite production workflows.

``base_url`` may point at another machine (the GPU server). Put a token in the
environment variable named by ``comfyui.api_token_env`` when ComfyUI sits
behind a reverse proxy that requires one; the header is only sent when a token
is configured, so a plain local ComfyUI keeps working unchanged.
"""

import json
import urllib.parse
import urllib.request

from film_studio.auth import resolve_secret
from film_studio.errors import FilmError


class ComfyUIClient:
    def __init__(self, base_url, *, opener=None, timeout=30, token=None):
        self.base_url = base_url.rstrip("/")
        self.opener = opener or urllib.request.urlopen
        self.timeout = timeout
        self.token = token

    @classmethod
    def from_config(cls, config, *, opener=None):
        settings = config["comfyui"]
        token_env = settings.get("api_token_env")
        token = resolve_secret(token_env) if token_env else None
        return cls(
            settings["base_url"],
            opener=opener,
            timeout=settings.get("timeout_seconds") or 30,
            token=token,
        )

    def queue(self):
        data = self._request("/queue")
        running = data.get("queue_running") or []
        pending = data.get("queue_pending") or []
        return {"running": len(running), "pending": len(pending), "busy": bool(running or pending), "raw_counts": {"running": len(running), "pending": len(pending)}}

    def submit(self, workflow, *, client_id):
        response = self._request("/prompt", {"prompt": workflow, "client_id": client_id})
        if response.get("node_errors"):
            raise FilmError("comfyui_node_errors", "ComfyUI rejected the workflow", status_code=502, details={"node_errors": response["node_errors"]})
        prompt_id = response.get("prompt_id")
        if not prompt_id:
            raise FilmError("comfyui_no_prompt", "ComfyUI did not return a prompt_id", status_code=502)
        return {"prompt_id": prompt_id, "number": response.get("number")}

    def history(self, prompt_id):
        return self._request(f"/history/{urllib.parse.quote(prompt_id)}")

    def free_models(self):
        return self._request("/free", {"unload_models": True, "free_memory": True})

    def delete_queued(self, prompt_id):
        return self._request("/queue", {"delete": [prompt_id]})

    def interrupt(self):
        return self._request("/interrupt", {})

    def view_url(self, filename, subfolder="", file_type="output"):
        query = urllib.parse.urlencode({"filename": filename, "subfolder": subfolder, "type": file_type})
        return f"{self.base_url}/view?{query}"

    def _request(self, path, payload=None):
        data = None
        headers = {}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(self.base_url + path, data=data, headers=headers)
        try:
            with self.opener(request, timeout=self.timeout) as response:
                body = response.read().decode("utf-8")
        except Exception as exc:  # noqa: BLE001 - network failures become a typed error
            raise FilmError("comfyui_unreachable", str(exc), status_code=503) from exc
        if not body:
            return {}
        try:
            return json.loads(body)
        except json.JSONDecodeError as exc:
            raise FilmError("comfyui_bad_response", "ComfyUI returned non-JSON", status_code=502) from exc
