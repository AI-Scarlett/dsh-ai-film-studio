"""File-backed project repository.

PostgreSQL remains the production target. This repository implements the same
project relations so the gateway can be tested and copied to Ubuntu before the
database service is provisioned. Each mutation writes a new JSON revision.
"""

import json
import os
import re
import shutil
import tempfile
import threading
from contextlib import contextmanager
from pathlib import Path

from .errors import FilmError
from .ids import file_sha256, new_id, require_id
from .timeutil import utc_now
from .workflow import transition

_WRITE_LOCKS = {}
_WRITE_LOCKS_GUARD = threading.Lock()
_MAX_REVISION_SNAPSHOTS = 200


@contextmanager
def _project_file_lock(path):
    """Serialize project writes across threads and worker processes."""
    key = str(path.resolve())
    with _WRITE_LOCKS_GUARD:
        lock = _WRITE_LOCKS.setdefault(key, threading.RLock())
    with lock:
        lock_path = path.with_name(path.name + ".lock")
        lock_path.parent.mkdir(parents=True, exist_ok=True)
        with lock_path.open("a+b") as handle:
            if handle.tell() == 0:
                handle.write(b"0")
                handle.flush()
            handle.seek(0)
            try:
                import fcntl
            except ImportError:
                fcntl = None
            if fcntl is None:
                import msvcrt
                msvcrt.locking(handle.fileno(), msvcrt.LK_LOCK, 1)
                try:
                    yield
                finally:
                    handle.seek(0)
                    msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
                try:
                    yield
                finally:
                    fcntl.flock(handle.fileno(), fcntl.LOCK_UN)


class ProjectRepository:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def _world(defaults, current=None):
        world = {"ethnicity": "", "cultural_style": "", **(current or {})}
        for key in "exact_era country region culture technology architecture transport props costume lighting tone_style forbidden_items ethnicity cultural_style".split():
            if key in defaults:
                world[key] = str(defaults[key] or "").strip()
        return world

    def create_project(self, name, *, brief="", owner=None, world_defaults=None):
        if not isinstance(name, str) or not name.strip():
            raise FilmError("invalid_payload", "project name is required", status_code=400)
        defaults = world_defaults if isinstance(world_defaults, dict) else {}
        project_id = new_id("project")
        project = {
            "project_id": project_id,
            "name": name.strip(),
            "brief": brief or "",
            "narrative_design": None,
            "world_defaults": self._world(defaults),
            "owner": owner,
            "status": "draft",
            "stage": "created",
            "created_at": utc_now(),
            "updated_at": utc_now(),
            "story_development": None,
            "revision": 0,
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

    def update_project(self, project_id, *, name=None, brief=None, narrative=None, world_defaults=None, story_development=None, director_plan=None, camera_plan=None, performance_plan=None, storyboard_meta=None, constraint_audit=None, storyboard_frame_images=None):
        """Update the project's own name, story brief, narrative design or world defaults."""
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
        if narrative is not None:
            if not isinstance(narrative, dict):
                raise FilmError("invalid_payload", "project narrative must be an object", status_code=400)
            project["narrative_design"] = narrative
            changed.append("narrative_design")
        if world_defaults is not None:
            if not isinstance(world_defaults, dict):
                raise FilmError("invalid_payload", "project world_defaults must be an object", status_code=400)
            current = project.get("world_defaults") if isinstance(project.get("world_defaults"), dict) else {}
            project["world_defaults"] = self._world(world_defaults, current)
            changed.append("world_defaults")
        for key, value in (("story_development", story_development), ("director_plan", director_plan), ("camera_plan", camera_plan), ("performance_plan", performance_plan), ("storyboard_meta", storyboard_meta), ("constraint_audit", constraint_audit)):
            if value is not None:
                if not isinstance(value, dict):
                    raise FilmError("invalid_payload", f"{key} must be an object", status_code=400)
                project[key] = value
                changed.append(key)
        if storyboard_frame_images is not None:
            if not isinstance(storyboard_frame_images, list):
                raise FilmError("invalid_payload", "storyboard_frame_images must be an array", status_code=400)
            project["storyboard_frame_images"] = storyboard_frame_images
            changed.append("storyboard_frame_images")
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
            if declared_version is None or int(declared_version) != int(latest_screenplay["version"]):
                raise FilmError("screenplay_version_mismatch", "screenplay breakdown does not match the latest screenplay version", status_code=409)
            skipped = next((entry for entry in project.get("skipped_stages") or []
                if isinstance(entry, dict) and entry.get("stage") in {"review", "screenplay_review"}
                and int(entry.get("screenplay_version") or 0) == int(latest_screenplay["version"])
                and str(entry.get("reason") or "").strip()), None)
            if latest_screenplay.get("status") not in {"approved", "locked"} and not skipped:
                raise FilmError("screenplay_review_required", "approve the screenplay or skip review with a reason before importing its breakdown", status_code=409)
            if skipped:
                project.setdefault("events", []).append({"event": "screenplay_review_skipped", "at": utc_now(), "details": {"reason": skipped["reason"]}})
        document = dict(document)
        document["project_id"] = project_id
        document["imported_at"] = utc_now()
        document["review_status"] = document.get("review_status") or "pending"
        project["analysis_reports"].append(document)
        project["characters"] = document.get("characters") or project["characters"]
        project["locations"] = document.get("scenes") or project["locations"]
        if screenplay_breakdown:
            # A re-import is a fresh decomposition of the same screenplay: drop
            # the previous breakdown shots but never touch manually planned
            # shots.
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
                if screenplay_breakdown:
                    shot["source"] = "decomposition"
                    shot["screenplay_version"] = version
                project["shots"].append(shot)
        project["stage"] = "analysis_imported"
        self._write(project, "analysis_imported")
        return document

    def save_screenplay(self, project_id, *, title, body, author="user", revision_request=False, asset_bible=None):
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
        if asset_bible is not None:
            item["asset_bible"] = asset_bible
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

    def update_shot(self, project_id, shot_id, patch):
        """Edit a planned shot in place."""
        project = self.get(project_id)
        shot = self._find(project["shots"], "shot_id", shot_id)
        editable = {
            "prompt", "negative_prompt", "reference_assets",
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
            "prompt", "negative_prompt", "reference_assets",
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

    def review(self, project_id, *, target_type, target_id, decision, reviewer, notes="", screenplay_version=None, score_report=None):
        if decision not in {"approved", "rejected", "needs_review"}:
            raise FilmError("invalid_review", "decision must be approved, rejected, or needs_review", status_code=400)
        project = self.get(project_id)
        target = self._target(project, target_type, target_id)
        approval_summary = None
        if target_type == "screenplay" and decision == "approved":
            if not project.get("screenplays") or project["screenplays"][-1].get("screenplay_id") != target_id:
                raise FilmError("screenplay_version_mismatch", "only the current screenplay version can be approved", status_code=409)
            if not isinstance(score_report, dict):
                raise FilmError("review_required", "no score report is attached to this screenplay", status_code=409)
            expected = target.get("version")
            if screenplay_version is None or int(screenplay_version) != int(expected or 0):
                raise FilmError("screenplay_version_mismatch", "score report does not match the current screenplay version", status_code=409)
            score = score_report.get("total_score", score_report.get("average", score_report.get("score")))
            try:
                score = float(score)
            except (TypeError, ValueError):
                score = None
            if score is None:
                raise FilmError("review_incomplete", "score report has no numeric total score", status_code=409)
            if score < 80:
                raise FilmError("score_below_threshold", f"score {score:g} < 80", status_code=409)
            if score_report.get("format_passed") is not True and score_report.get("format_ok") is not True:
                raise FilmError("format_check_failed", "format check failed", status_code=409)
            if score_report.get("compliance_veto") is True:
                raise FilmError("compliance_veto", "compliance veto", status_code=409)
            checks = score_report.get("ai_checks") if isinstance(score_report.get("ai_checks"), list) else score_report.get("results")
            ai_ok = (isinstance(checks, list) and bool(checks) and all(
                item.get("passed") is True or (item.get("ok") is True and item.get("ai_check_complete") is True)
                for item in checks if isinstance(item, dict)
            ) and all(isinstance(item, dict) for item in checks)) or score_report.get("ai_check_complete") is True
            if not ai_ok:
                raise FilmError("ai_checks_failed", "AI checks are incomplete or failed", status_code=409)
            try:
                spread = float(score_report.get("score_spread", score_report.get("disagreement", 0)) or 0)
            except (TypeError, ValueError):
                spread = 0
            if spread >= 15 and not str(notes or "").strip():
                raise FilmError("human_review_required", "score disagreement requires a human review note", status_code=409)
            approval_summary = {"total_score": score, "format_passed": True, "compliance_veto": False, "ai_check_passed": True, "score_spread": spread}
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
            "screenplay_version": target.get("version") if target_type == "screenplay" else None,
            "score_report": score_report if approval_summary else None,
            "created_at": utc_now(),
        }
        project["reviews"].append(record)
        if approval_summary:
            project["latest_review"] = record
        self._write(project, "review_recorded", {"review_id": record["review_id"]})
        return record

    def skip_stage(self, project_id, stage, reason):
        project = self.get(project_id)
        if not reason or not str(reason).strip():
            raise FilmError("skip_reason_required", "skipped stages require a reason", status_code=400)
        latest = project.get("screenplays", [])[-1] if project.get("screenplays") else None
        project["skipped_stages"].append({"stage": stage, "reason": reason.strip(), "screenplay_version": latest.get("version") if latest else None, "at": utc_now()})
        self._write(project, "stage_skipped", {"stage": stage})
        return project["skipped_stages"][-1]

    def record_export(self, project_id, export):
        project = self.get(project_id)
        item = dict(export)
        item.setdefault("export_id", new_id("export"))
        item.setdefault("created_at", utc_now())
        project["exports"].append(item)
        project["stage"] = "exported" if item.get("status") == "completed" and item.get("gate_status") == "ready" else "export_draft"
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
            try:
                revision_number = int(payload.get("revision", serial))
            except (TypeError, ValueError):
                continue
            items.append({
                "revision": revision_number,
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
        current = self.get(project_id)
        serial = str(revision)
        if not re.fullmatch(r"\d{1,6}", serial):
            raise FilmError("invalid_revision", "revision must be a numeric serial", status_code=400)
        directory = self._path(project_id).parent / "revisions"
        number = int(serial)
        matches = sorted(
            path for path in directory.glob("*.json")
            if (match := re.match(r"^(\d+)(?:-[A-Za-z0-9_-]+)?\.json$", path.name))
            and int(match.group(1)) == number
        )
        if not matches:
            raise FilmError("not_found", "revision not found", status_code=404)
        snapshot = json.loads(matches[0].read_text(encoding="utf-8"))
        if snapshot.get("project_id") != project_id:
            raise FilmError("project_mismatch", "revision belongs to another project", status_code=409)
        snapshot["revision"] = int(current.get("revision") or 0)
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
        try:
            safe_id = require_id(project_id, "project_id")
        except ValueError as exc:
            raise FilmError("invalid_project_id", str(exc), status_code=400) from exc
        path = (self.root / safe_id / "project.json").resolve()
        if self.root not in path.parents:
            raise FilmError("invalid_project_id", "project_id escapes the project root", status_code=400)
        return path

    def _read(self, project_id):
        path = self._path(project_id)
        if not path.is_file():
            raise FilmError("not_found", "project not found", status_code=404)
        project = json.loads(path.read_text(encoding="utf-8"))
        project.setdefault("story_development", None)
        if "revision" not in project:
            revisions = path.parent / "revisions"
            serials = []
            if revisions.is_dir():
                for item in revisions.glob("*.json"):
                    match = re.match(r"^(\d+)(?:-|\.)", item.name)
                    if match:
                        serials.append(int(match.group(1)))
            project["revision"] = max(serials, default=0)
        return project

    def _write(self, project, event, details=None):
        path = self._path(project["project_id"])
        path.parent.mkdir(parents=True, exist_ok=True)
        revisions = path.parent / "revisions"
        revisions.mkdir(exist_ok=True)
        with _project_file_lock(path):
            current_revision = 0
            if path.is_file():
                current_revision = int(json.loads(path.read_text(encoding="utf-8")).get("revision") or 0)
            requested_revision = int(project.get("revision") or 0)
            if current_revision != requested_revision:
                raise FilmError("revision_conflict", "project changed during this update; reload and retry", status_code=409)
            project["revision"] = current_revision + 1
            project["updated_at"] = utc_now()
            project.setdefault("events", []).append({"event": event, "at": project["updated_at"], "details": details or {}})
            serial = project["revision"]
            text = json.dumps(project, ensure_ascii=False, indent=2)
            snapshot = revisions / f"{serial:04d}-{event}.json"
            snapshot.write_text(text, encoding="utf-8")
            fd, temporary_name = tempfile.mkstemp(prefix=".project-", suffix=".json.tmp", dir=path.parent)
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as temporary:
                    temporary.write(text)
                    temporary.flush()
                    os.fsync(temporary.fileno())
                os.replace(temporary_name, path)
                try:
                    directory_fd = os.open(path.parent, os.O_RDONLY)
                    try:
                        os.fsync(directory_fd)
                    finally:
                        os.close(directory_fd)
                except OSError:
                    pass
            finally:
                try:
                    os.unlink(temporary_name)
                except FileNotFoundError:
                    pass
            snapshots = sorted(revisions.glob("*.json"), key=lambda item: item.name)
            for old in snapshots[:-_MAX_REVISION_SNAPSHOTS]:
                old.unlink(missing_ok=True)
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
