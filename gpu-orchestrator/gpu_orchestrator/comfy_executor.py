"""ComfyUI worker boundary for H3 renders.

Renders run on the ComfyUI instance named by ``comfyui.base_url``. That
instance normally lives on the GPU server, so the orchestrator only needs
network access to it; nothing about the workflow is copied to the client
machine.

The H3 workflow file, its input bindings, and the model names inside it are
inventory items: this module refuses to guess them.
"""

import hashlib
import shutil
from pathlib import Path

from film_studio.errors import FilmError
from film_studio.timeutil import utc_now

ALLOWED_WORKFLOWS = {"h3_fl2va", "h3_ref2va"}


class ComfyUIExecutor:
    def __init__(self, config, client=None):
        self.config = config
        self._client = client
        self.jobs = {}

    @property
    def client(self):
        if self._client is None:
            from comfyui_adapter.client import ComfyUIClient

            self._client = ComfyUIClient.from_config(self.config)
        return self._client

    @property
    def input_dir(self):
        setting = self.config["comfyui"].get("input_dir")
        return Path(setting).expanduser() if setting else None

    def stage_references(self, assets):
        """Copy reference images into ComfyUI's input directory.

        ``LoadImage`` resolves names inside its own input folder, so a path in
        the Film Studio ingest directory cannot be used directly. Copies carry
        a short hash so two projects cannot collide.
        """
        staged = []
        for asset in assets:
            source = Path(str(asset)).expanduser()
            if not source.is_file():
                raise FilmError("reference_missing", f"reference asset not found: {source}", status_code=400)
            target_dir = self.input_dir
            if target_dir is None:
                staged.append(source.name)
                continue
            if not target_dir.is_dir():
                raise FilmError(
                    "comfyui_input_missing",
                    f"ComfyUI input dir does not exist: {target_dir}",
                    status_code=500,
                )
            digest = hashlib.sha256(str(source).encode("utf-8")).hexdigest()[:10]
            target = target_dir / f"film-{digest}-{source.name}"
            if not target.exists():
                shutil.copy2(source, target)
            staged.append(target.name)
        return staged

    def prepare_for(self, task):
        """Release H3 models before a Qwen task needs the same GPU."""
        if task.get("engine") == "qwen3_vl":
            self.unload()

    def unload(self):
        if self.config["comfyui"].get("unload_before_qwen", True):
            try:
                self.client.free_models()
            except FilmError:
                # The VRAM admission check is the authoritative gate; an
                # unreachable ComfyUI must not fail an unrelated task here.
                pass

    def start(self, task):
        try:
            from comfyui_adapter.workflows import apply_bindings, load_workflow
        except ImportError as exc:  # noqa: BLE001 - compose the deployment error
            raise FilmError(
                "adapter_missing",
                "comfyui-adapter is not importable; add it to PYTHONPATH",
                status_code=500,
            ) from exc
        name = task.get("workflow") or task.get("profile")
        if name not in ALLOWED_WORKFLOWS:
            raise FilmError("workflow_not_allowed", "only the inventoried H3 workflows may be submitted", status_code=409)
        profile = (self.config.get("profiles") or {}).get(name) or {}
        workflow_path = profile.get("workflow_file")
        if not workflow_path:
            raise FilmError("workflow_missing", f"{name} workflow file is not inventoried", status_code=409)
        workflow = load_workflow(workflow_path)
        payload = task.get("payload") or {}
        references = self.stage_references(payload.get("reference_assets") or [])
        values = {
            "prompt": payload.get("prompt") or "",
            "negative_prompt": payload.get("negative_prompt"),
            "seed": payload.get("seed"),
            "duration_seconds": payload.get("duration_seconds"),
            "reference": references[0] if len(references) > 0 else None,
            "reference_2": references[1] if len(references) > 1 else None,
        }
        if not values["prompt"].strip():
            raise FilmError("prompt_required", "a shot prompt is required before H3 submission", status_code=400)
        patched = apply_bindings(workflow, profile.get("bindings"), values)
        submitted = self.client.submit(patched, client_id=self.config["comfyui"].get("client_id") or "dsh-ai-film-studio")
        self.jobs[task["task_id"]] = {"prompt_id": submitted["prompt_id"], "workflow": name}
        return {
            "mode": "comfyui",
            "pids": [],
            "prompt_id": submitted["prompt_id"],
            "workflow": name,
            "started_at": utc_now(),
        }

    def poll(self, task):
        job = self.jobs.get(task["task_id"])
        if job is None:
            return {"status": "failed", "code": "missing_job", "message": "ComfyUI job is missing from this process"}
        from comfyui_adapter.workflows import output_files

        parsed = output_files(self.client.history(job["prompt_id"]), job["prompt_id"])
        if parsed["status"] in {"error", "failed"}:
            return {"status": "failed", "code": "comfyui_failed", "message": f"ComfyUI reported {parsed['status']}"}
        if parsed["completed"]:
            files = [
                {**item, "view_url": self.client.view_url(item["filename"], item["subfolder"], item["type"])}
                for item in parsed["files"]
            ]
            return {
                "status": "completed",
                "result": {
                    "prompt_id": job["prompt_id"],
                    "workflow": job["workflow"],
                    "output_files": files,
                },
                "heartbeat_at": utc_now(),
            }
        return {"status": "running", "heartbeat_at": utc_now()}

    def cancel(self, task):
        job = self.jobs.get(task["task_id"])
        note = "cancel only removes a queued prompt; a running ComfyUI job keeps rendering"
        if job and self.config["comfyui"].get("interrupt_on_cancel") is True:
            self.client.interrupt()
            note = "running prompt interrupted"
        elif job:
            self.client.delete_queued(job["prompt_id"])
        return {"cancelled": True, "note": note}

    def release(self, task):
        if self.config["comfyui"].get("unload_before_qwen", True):
            try:
                self.client.free_models()
            except FilmError:
                # A failed unload is reported by the VRAM check in the scheduler,
                # so do not fail the task here.
                pass
        self.jobs.pop(task["task_id"], None)
        return {"released": True, "expected_pids": []}
