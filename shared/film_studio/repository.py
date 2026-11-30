"""File-backed project repository.

PostgreSQL remains the production target. This repository implements the same
project relations so the gateway can be tested and copied to Ubuntu before the
database service is provisioned. Each mutation writes a new JSON revision.
"""

import json
import shutil
from pathlib import Path

from .errors import FilmError
from .ids import file_sha256, new_id, require_id
from .timeutil import utc_now
from .workflow import transition


class ProjectRepository:
    def __init__(self, root):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)

    def create_project(self, name, *, brief="", owner=None):
        if not isinstance(name, str) or not name.strip():
            raise FilmError("invalid_payload", "project name is required", status_code=400)
        project_id = new_id("project")
        project = {
            "project_id": project_id,
            "name": name.strip(),
            "brief": brief or "",
            "owner": owner,
            "status": "draft",
            "stage": "created",
            "created_at": utc_now(),
            "updated_at": utc_now(),
            "assets": [],
            "analysis_reports": [],
            "characters": [],
            "locations": [],
            "screenplays": [],
            "storyboards": [],
            "shots": [],
            "reviews": [],
            "exports": [],
            "events": [],
            "skipped_stages": [],
        }
        self._write(project, "project_created")
        return project

    def list_projects(self):
        return [self._read(path.parent.name) for path in sorted(self.root.glob("*/project.json"))]

    def get(self, project_id):
        require_id(project_id, "project_id")
        return self._read(project_id)

    def add_asset(self, project_id, *, path, kind, source="import"):
        project = self.get(project_id)
        file_path = Path(path)
        if not file_path.is_file():
            raise FilmError("asset_missing", "asset file does not exist", status_code=400)
        asset = {
            "asset_id": new_id("asset"),
            "kind": kind,
            "path": str(file_path),
            "sha256": file_sha256(file_path),
            "bytes": file_path.stat().st_size,
            "source": source,
            "created_at": utc_now(),
        }
        project["assets"].append(asset)
        self._write(project, "asset_imported", {"asset_id": asset["asset_id"]})
        return asset

    def import_analysis(self, project_id, document):
        project = self.get(project_id)
        if document.get("project_id") not in {None, project_id}:
            raise FilmError("project_mismatch", "analysis document belongs to another project", status_code=409)
        document = dict(document)
        document["project_id"] = project_id
        document["imported_at"] = utc_now()
        document["review_status"] = document.get("review_status") or "pending"
        project["analysis_reports"].append(document)
        project["characters"] = document.get("characters") or project["characters"]
        project["locations"] = document.get("scenes") or project["locations"]
        if document.get("shots"):
            for shot in document["shots"]:
                shot = dict(shot)
                shot.setdefault("shot_id", shot.get("id") or new_id("shot"))
                shot.setdefault("status", "draft")
                shot.setdefault("renders", [])
                project["shots"].append(shot)
        project["stage"] = "analysis_imported"
        self._write(project, "analysis_imported")
        return document

    def save_screenplay(self, project_id, *, title, body, author="user"):
        project = self.get(project_id)
        current = project["screenplays"][-1]["status"] if project["screenplays"] else "draft"
        if current == "locked":
            raise FilmError("locked", "locked screenplay cannot be overwritten; create a new version after unlocking", status_code=409)
        if current == "approved":
            raise FilmError("confirmation_required", "approved screenplay cannot be overwritten without an explicit revision request", status_code=409)
        version = len(project["screenplays"]) + 1
        item = {
            "screenplay_id": new_id("screenplay"),
            "version": version,
            "title": title,
            "body": body,
            "author": author,
            "status": "draft",
            "created_at": utc_now(),
        }
        project["screenplays"].append(item)
        project["stage"] = "screenplay"
        self._write(project, "screenplay_saved", {"version": version})
        return item

    def save_characters(self, project_id, characters):
        return self._replace_collection(project_id, "characters", characters, "characters_updated")

    def save_locations(self, project_id, locations):
        return self._replace_collection(project_id, "locations", locations, "locations_updated")

    def create_storyboard(self, project_id, *, title, shot_ids=None):
        project = self.get(project_id)
        item = {
            "storyboard_id": new_id("storyboard"),
            "title": title,
            "shot_ids": shot_ids or [],
            "status": "draft",
            "created_at": utc_now(),
        }
        project["storyboards"].append(item)
        project["stage"] = "storyboard"
        self._write(project, "storyboard_created", {"storyboard_id": item["storyboard_id"]})
        return item

    def create_shot(self, project_id, shot):
        project = self.get(project_id)
        item = {
            "shot_id": shot.get("shot_id") or new_id("shot"),
            "status": "draft",
            "review_status": "pending",
            "renders": [],
            "prompt": shot.get("prompt") or "",
            "negative_prompt": shot.get("negative_prompt"),
            "workflow": shot.get("workflow"),
            "reference_assets": shot.get("reference_assets") or [],
            "parameters": shot.get("parameters") or {},
            "duration_seconds": shot.get("duration_seconds"),
            "seed": shot.get("seed"),
            "scene_id": shot.get("scene_id"),
            "created_at": utc_now(),
        }
        project["shots"].append(item)
        self._write(project, "shot_created", {"shot_id": item["shot_id"]})
        return item

    def update_shot_render(self, project_id, shot_id, render):
        project = self.get(project_id)
        shot = self._find(project["shots"], "shot_id", shot_id)
        version = len(shot["renders"]) + 1
        record = dict(render)
        record["version"] = version
        record.setdefault("render_id", new_id("render"))
        record.setdefault("created_at", utc_now())
        shot["renders"].append(record)
        if record.get("status"):
            shot["status"] = record["status"]
        self._write(project, "shot_render_recorded", {"shot_id": shot_id, "version": version})
        return record

    def review(self, project_id, *, target_type, target_id, decision, reviewer, notes=""):
        if decision not in {"approved", "rejected", "needs_review"}:
            raise FilmError("invalid_review", "decision must be approved, rejected, or needs_review", status_code=400)
        project = self.get(project_id)
        target = self._target(project, target_type, target_id)
        current = target.get("status") or target.get("review_status") or "draft"
        if "status" in target:
            target["status"] = transition(current if current in {"draft", "pending_review", "approved", "locked", "generating"} else "draft", "approved" if decision == "approved" else "draft")
        target["review_status"] = decision
        record = {
            "review_id": new_id("review"),
            "target_type": target_type,
            "target_id": target_id,
            "decision": decision,
            "reviewer": reviewer,
            "notes": notes,
            "created_at": utc_now(),
        }
        project["reviews"].append(record)
        self._write(project, "review_recorded", {"review_id": record["review_id"]})
        return record

    def skip_stage(self, project_id, stage, reason):
        project = self.get(project_id)
        if not reason or not str(reason).strip():
            raise FilmError("skip_reason_required", "skipped stages require a reason", status_code=400)
        project["skipped_stages"].append({"stage": stage, "reason": reason.strip(), "at": utc_now()})
        self._write(project, "stage_skipped", {"stage": stage})
        return project["skipped_stages"][-1]

    def record_export(self, project_id, export):
        project = self.get(project_id)
        item = dict(export)
        item.setdefault("export_id", new_id("export"))
        item.setdefault("created_at", utc_now())
        project["exports"].append(item)
        project["stage"] = "exported"
        self._write(project, "export_recorded", {"export_id": item["export_id"]})
        return item

    def _replace_collection(self, project_id, key, items, event):
        if not isinstance(items, list):
            raise FilmError("invalid_payload", f"{key} must be a list", status_code=400)
        project = self.get(project_id)
        project[key] = items
        self._write(project, event, {"count": len(items)})
        return items

    def _target(self, project, target_type, target_id):
        mapping = {
            "screenplay": ("screenplays", "screenplay_id"),
            "shot": ("shots", "shot_id"),
            "storyboard": ("storyboards", "storyboard_id"),
            "character": ("characters", "id"),
            "location": ("locations", "id"),
        }
        if target_type not in mapping:
            raise FilmError("invalid_target", "unsupported review target", status_code=400)
        collection, field = mapping[target_type]
        return self._find(project[collection], field, target_id)

    def _find(self, items, field, value):
        for item in items:
            if item.get(field) == value or item.get("id") == value:
                return item
        raise FilmError("not_found", f"{field} not found", status_code=404)

    def _path(self, project_id):
        return self.root / project_id / "project.json"

    def _read(self, project_id):
        path = self._path(project_id)
        if not path.is_file():
            raise FilmError("not_found", "project not found", status_code=404)
        return json.loads(path.read_text(encoding="utf-8"))

    def _write(self, project, event, details=None):
        project["updated_at"] = utc_now()
        project["events"].append({"event": event, "at": project["updated_at"], "details": details or {}})
        path = self._path(project["project_id"])
        path.parent.mkdir(parents=True, exist_ok=True)
        revisions = path.parent / "revisions"
        revisions.mkdir(exist_ok=True)
        serial = len(list(revisions.glob("*.json"))) + 1
        text = json.dumps(project, ensure_ascii=False, indent=2)
        (revisions / f"{serial:04d}-{event}.json").write_text(text, encoding="utf-8")
        temporary = path.with_suffix(".json.tmp")
        temporary.write_text(text, encoding="utf-8")
        temporary.replace(path)
        return project


def export_project_tree(project, destination):
    dest = Path(destination)
    if dest.exists():
        raise FilmError("export_exists", "export destination already exists", status_code=409)
    dest.mkdir(parents=True)
    (dest / "project.json").write_text(json.dumps(project, ensure_ascii=False, indent=2), encoding="utf-8")
    for folder in ("source", "analysis", "reports", "screenplay", "characters", "locations", "storyboards", "shots", "audio", "exports", "metadata"):
        (dest / folder).mkdir()
    return dest
