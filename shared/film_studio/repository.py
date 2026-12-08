"""File-backed project repository.

PostgreSQL remains the production target. This repository implements the same
project relations so the gateway can be tested and copied to Ubuntu before the
database service is provisioned. Each mutation writes a new JSON revision.
"""

import json
import re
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

    def update_project(self, project_id, *, name=None, brief=None):
        """Update the project's own name/story brief without touching assets."""
        project = self.get(project_id)
        changed = []
        if name is not None:
            if not isinstance(name, str) or not name.strip():
                raise FilmError("invalid_payload", "project name is required", status_code=400)
            project["name"] = name.strip()
            changed.append("name")
        if brief is not None:
            if not isinstance(brief, str):
                raise FilmError("invalid_payload", "project brief must be a string", status_code=400)
            project["brief"] = brief
            changed.append("brief")
        if changed:
            project["updated_at"] = utc_now()
            self._write(project, "project_updated", {"fields": changed})
        return project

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
        raw_source = document.get("source")
        source = raw_source if isinstance(raw_source, dict) else {}
        screenplay_breakdown = source.get("kind") == "screenplay"
        latest_screenplay = None
        if screenplay_breakdown:
            if not project["screenplays"]:
                raise FilmError("screenplay_required", "save a screenplay before importing its breakdown", status_code=409)
            latest_screenplay = project["screenplays"][-1]
            declared_version = document.get("screenplay_version")
            if declared_version is None:
                declared_version = source.get("screenplay_version")
            if declared_version is not None and declared_version != latest_screenplay["version"]:
                raise FilmError("screenplay_version_mismatch", "screenplay breakdown does not match the latest screenplay version", status_code=409)
            skipped = {
                entry.get("stage")
                for entry in project.get("skipped_stages") or []
                if isinstance(entry, dict)
            }
            if latest_screenplay.get("status") not in {"approved", "locked"} and "screenplay_review" not in skipped:
                raise FilmError("screenplay_review_required", "approve the screenplay before importing its breakdown", status_code=409)
        document = dict(document)
        document["project_id"] = project_id
        document["imported_at"] = utc_now()
        document["review_status"] = document.get("review_status") or "pending"
        project["analysis_reports"].append(document)
        project["characters"] = document.get("characters") or project["characters"]
        project["locations"] = document.get("scenes") or project["locations"]
        if screenplay_breakdown:
            # A re-import is a fresh decomposition of the same screenplay: drop
            # the previous breakdown shots but never touch manually planned or
            # rendered shots.
            version = latest_screenplay["version"]
            project["shots"] = [
                shot for shot in project["shots"]
                if shot.get("source") != "decomposition"
                and not str(shot.get("shot_id") or shot.get("id") or "").startswith("decomp_")
            ]
        if document.get("shots"):
            for shot in document["shots"]:
                shot = dict(shot)
                shot.setdefault("shot_id", shot.get("id") or new_id("shot"))
                shot.setdefault("status", "draft")
                shot.setdefault("renders", [])
                if screenplay_breakdown:
                    shot["source"] = "decomposition"
                    shot["screenplay_version"] = version
                project["shots"].append(shot)
        project["stage"] = "analysis_imported"
        self._write(project, "analysis_imported")
        return document

    def save_screenplay(self, project_id, *, title, body, author="user", revision_request=False):
        project = self.get(project_id)
        current = project["screenplays"][-1]["status"] if project["screenplays"] else "draft"
        if current == "locked":
            raise FilmError("locked", "locked screenplay cannot be overwritten; create a new version after unlocking", status_code=409)
        if current == "approved" and not revision_request:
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
        event = "screenplay_revision_requested" if current == "approved" else "screenplay_saved"
        self._write(project, event, {"version": version})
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

    def update_shot(self, project_id, shot_id, patch):
        """Edit a planned shot in place; renders already recorded stay attached."""
        project = self.get(project_id)
        shot = self._find(project["shots"], "shot_id", shot_id)
        editable = {
            "prompt", "negative_prompt", "workflow", "reference_assets",
            "parameters", "duration_seconds", "seed", "scene_id",
        }
        changed = []
        for key, value in (patch or {}).items():
            if key not in editable:
                continue
            shot[key] = value
            changed.append(key)
        if not changed:
            raise FilmError("invalid_payload", "no editable shot field was supplied", status_code=400)
        shot["updated_at"] = utc_now()
        self._write(project, "shot_updated", {"shot_id": shot_id, "fields": sorted(changed)})
        return shot

    def apply_shot_patches(self, project_id, patches):
        """Apply many planned-shot edits as one revision.

        Every shot id is resolved before anything is mutated, so a bad id
        rejects the whole batch instead of leaving a half-applied prompt set.
        """
        if not patches:
            raise FilmError("invalid_payload", "shots must not be empty", status_code=400)
        project = self.get(project_id)
        editable = {
            "prompt", "negative_prompt", "workflow", "reference_assets",
            "parameters", "duration_seconds", "seed", "scene_id",
        }
        resolved = []
        for patch in patches:
            patch = patch or {}
            shot = self._find(project["shots"], "shot_id", patch.get("shot_id"))
            resolved.append((shot, patch))
        updated = []
        shot_ids = []
        for shot, patch in resolved:
            changed = False
            for key, value in patch.items():
                if key == "shot_id" or key not in editable:
                    continue
                shot[key] = value
                changed = True
            if not changed:
                continue
            shot["updated_at"] = utc_now()
            updated.append(shot)
            shot_ids.append(shot["shot_id"])
        self._write(project, "shot_prompts_applied", {"count": len(shot_ids), "shot_ids": shot_ids})
        return updated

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

    def list_revisions(self, project_id):
        """Every ``revisions/NNNN-event.json`` snapshot, newest metadata only."""
        self.get(project_id)
        directory = self._path(project_id).parent / "revisions"
        if not directory.is_dir():
            return []
        items = []
        for path in sorted(directory.glob("*.json")):
            serial, _, event = path.name[:-5].partition("-")
            try:
                payload = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            items.append({
                "revision": serial,
                "event": event or "unknown",
                "at": payload.get("updated_at"),
                "stage": payload.get("stage"),
                "counts": {
                    "assets": len(payload.get("assets") or []),
                    "shots": len(payload.get("shots") or []),
                    "screenplays": len(payload.get("screenplays") or []),
                    "reports": len(payload.get("analysis_reports") or []),
                },
            })
        return items

    def restore_revision(self, project_id, revision):
        """Write one historical snapshot back as a new revision.

        Every mutation already leaves an immutable revision file, so restoring
        is append-only: nothing in the history is deleted or rewritten.
        """
        self.get(project_id)
        serial = str(revision)
        if not re.fullmatch(r"\d{1,6}", serial):
            raise FilmError("invalid_revision", "revision must be a numeric serial", status_code=400)
        directory = self._path(project_id).parent / "revisions"
        matches = sorted(directory.glob(f"{serial}-*.json"))
        if not matches:
            raise FilmError("not_found", "revision not found", status_code=404)
        snapshot = json.loads(matches[0].read_text(encoding="utf-8"))
        if snapshot.get("project_id") != project_id:
            raise FilmError("project_mismatch", "revision belongs to another project", status_code=409)
        return self._write(snapshot, "revision_restored", {"from": serial})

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
