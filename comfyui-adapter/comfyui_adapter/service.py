import json
from pathlib import Path

from film_studio.errors import FilmError
from film_studio.ids import new_id
from film_studio.timeutil import utc_now

from .client import ComfyUIClient
from .workflows import apply_bindings, load_workflow, output_files


class ComfyUIAdapter:
    def __init__(self, config, client=None):
        self.config = config
        self.client = client or ComfyUIClient(config["comfyui"]["base_url"])
        self.jobs = {}

    def prepare_shot(self, shot, *, workflow_name, bindings, output_dir):
        if workflow_name not in {"h3_fl2va", "h3_ref2va"}:
            raise FilmError("workflow_not_allowed", "only existing FL2VA and Ref2VA workflows are enabled", status_code=409)
        profile = self.config["profiles"].get(workflow_name) or {}
        workflow_path = profile.get("workflow_file")
        if not workflow_path:
            raise FilmError("workflow_missing", f"{workflow_name} workflow file is not inventoried", status_code=409)
        workflow = load_workflow(workflow_path)
        values = {
            "prompt": shot.get("prompt") or "",
            "negative_prompt": shot.get("negative_prompt"),
            "seed": shot.get("seed"),
            "duration_seconds": shot.get("duration_seconds"),
            "reference": (shot.get("reference_assets") or [None])[0],
        }
        if not values["prompt"].strip():
            raise FilmError("prompt_required", "a shot prompt is required before H3 submission", status_code=400)
        patched = apply_bindings(workflow, bindings, values)
        job_id = new_id("render")
        out = Path(output_dir)
        out.mkdir(parents=True, exist_ok=True)
        submitted_path = out / f"{job_id}.workflow.json"
        submitted_path.write_text(json.dumps(patched, ensure_ascii=False, indent=2), encoding="utf-8")
        job = {
            "job_id": job_id,
            "shot_id": shot.get("shot_id"),
            "workflow": workflow_name,
            "status": "prepared",
            "workflow_copy": str(submitted_path),
            "prompt_id": None,
            "created_at": utc_now(),
            "output_files": [],
        }
        self.jobs[job_id] = job
        return job

    def submit_prepared(self, job_id):
        job = self._job(job_id)
        if self.config["comfyui"].get("wait_for_queue_empty", True):
            queue = self.client.queue()
            if queue.get("busy"):
                raise FilmError("comfyui_busy", "ComfyUI queue is not empty", status_code=409, details=queue)
        workflow = json.loads(Path(job["workflow_copy"]).read_text(encoding="utf-8"))
        submitted = self.client.submit(workflow, client_id=self.config["comfyui"].get("client_id") or "dsh-ai-film-studio")
        job["prompt_id"] = submitted["prompt_id"]
        job["status"] = "submitted"
        job["submitted_at"] = utc_now()
        return job

    def refresh(self, job_id):
        job = self._job(job_id)
        if not job.get("prompt_id"):
            return job
        history = self.client.history(job["prompt_id"])
        parsed = output_files(history, job["prompt_id"])
        job["comfy_status"] = parsed["status"]
        job["output_files"] = [
            {**item, "view_url": self.client.view_url(item["filename"], item["subfolder"], item["type"])}
            for item in parsed["files"]
        ]
        if parsed["completed"]:
            job["status"] = "completed"
            job["finished_at"] = utc_now()
        elif parsed["status"] in {"error", "failed"}:
            job["status"] = "failed"
        return job

    def _job(self, job_id):
        job = self.jobs.get(job_id)
        if not job:
            raise FilmError("not_found", "render job not found", status_code=404)
        return job
