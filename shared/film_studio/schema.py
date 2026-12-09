"""Validation for the project JSON described in the deployment plan.

Unknown facts stay unknown. This module never fills missing video evidence.
"""

from .constants import CONFIDENCE_VALUES, UNKNOWN_MARKERS
from .errors import FilmError


def _require_mapping(value, field):
    if not isinstance(value, dict):
        raise FilmError("invalid_payload", f"{field} must be an object", status_code=400)
    return value


def _string(value, field, *, required=False, allow_empty=True):
    if value is None and not required:
        return None
    if not isinstance(value, str) or (not allow_empty and not value.strip()):
        raise FilmError("invalid_payload", f"{field} must be a string", status_code=400)
    return value


def _list(value, field):
    if value is None:
        return []
    if not isinstance(value, list):
        raise FilmError("invalid_payload", f"{field} must be a list", status_code=400)
    return value


def _marker(value, field):
    if value is None:
        return "unknown"
    if not isinstance(value, str):
        raise FilmError("invalid_payload", f"{field} must be a string marker", status_code=400)
    if value not in UNKNOWN_MARKERS and value not in CONFIDENCE_VALUES and not value.strip():
        raise FilmError("invalid_payload", f"{field} has an empty marker", status_code=400)
    return value


def evidence_item(raw, index):
    item = _require_mapping(raw, f"evidence[{index}]")
    return {
        "source": _string(item.get("source"), f"evidence[{index}].source", required=True, allow_empty=False),
        "quote": _string(item.get("quote"), f"evidence[{index}].quote") or "",
        "start_seconds": item.get("start_seconds"),
        "end_seconds": item.get("end_seconds"),
        "timestamp_precision": _marker(item.get("timestamp_precision"), f"evidence[{index}].timestamp_precision"),
        "confidence": _marker(item.get("confidence"), f"evidence[{index}].confidence"),
    }


def entity(raw, kind, index):
    item = _require_mapping(raw, f"{kind}[{index}]")
    name = _string(item.get("name"), f"{kind}[{index}].name", required=True, allow_empty=False)
    normalized = {
        "id": item.get("id") or f"{kind}_{index + 1:03d}",
        "name": name,
        "description": _string(item.get("description"), f"{kind}[{index}].description") or "",
        "attributes": item.get("attributes") if isinstance(item.get("attributes"), dict) else {},
        "unknown_fields": _list(item.get("unknown_fields"), f"{kind}[{index}].unknown_fields"),
        "evidence": [evidence_item(entry, i) for i, entry in enumerate(_list(item.get("evidence"), f"{kind}[{index}].evidence"))],
        "review_status": item.get("review_status") or "pending",
        "user_edits": _list(item.get("user_edits"), f"{kind}[{index}].user_edits"),
        "confidence": _marker(item.get("confidence"), f"{kind}[{index}].confidence"),
    }
    if item.get("ethnicity") is not None:
        normalized["ethnicity"] = (_string(item.get("ethnicity"), f"{kind}[{index}].ethnicity") or "").strip()
    if item.get("cultural_style") is not None:
        normalized["cultural_style"] = (_string(item.get("cultural_style"), f"{kind}[{index}].cultural_style") or "").strip()
    return normalized


def shot(raw, index):
    item = entity(raw, "shots", index)
    item.update({
        "scene_id": raw.get("scene_id"),
        "start_seconds": raw.get("start_seconds"),
        "end_seconds": raw.get("end_seconds"),
        "timestamp_precision": _marker(raw.get("timestamp_precision"), f"shots[{index}].timestamp_precision"),
        "shot_size": raw.get("shot_size") or "unknown",
        "camera": raw.get("camera") or "unknown",
        "movement": raw.get("movement") or "unknown",
        "action": raw.get("action") or "unknown",
        "dialogue": raw.get("dialogue") or "",
        "audio": raw.get("audio") or "unknown",
        "duration_seconds": raw.get("duration_seconds"),
    })
    if item["start_seconds"] is None or item["end_seconds"] is None:
        item["timestamp_precision"] = "unknown"
    return item


def analysis_document(raw):
    data = _require_mapping(raw, "analysis")
    source = _require_mapping(data.get("source") or {}, "source")
    analysis = _require_mapping(data.get("analysis") or {}, "analysis")
    return {
        "project_id": _string(data.get("project_id"), "project_id", required=True, allow_empty=False),
        "source": {
            "video": _string(source.get("video"), "source.video"),
            "analysis_report": _string(source.get("analysis_report"), "source.analysis_report"),
            "pdf_report": _string(source.get("pdf_report"), "source.pdf_report"),
        },
        "analysis": {
            "model": analysis.get("model") or "Qwen3-VL-4B",
            "status": analysis.get("status") or "completed",
            "summary": analysis.get("summary") or "",
            "duration_seconds": analysis.get("duration_seconds"),
        },
        "characters": [entity(item, "characters", i) for i, item in enumerate(_list(data.get("characters"), "characters"))],
        "scenes": [entity(item, "scenes", i) for i, item in enumerate(_list(data.get("scenes"), "scenes"))],
        "shots": [shot(item, i) for i, item in enumerate(_list(data.get("shots"), "shots"))],
        "evidence": [evidence_item(item, i) for i, item in enumerate(_list(data.get("evidence"), "evidence"))],
        "review_status": data.get("review_status") or "pending",
        "unparsed_sections": _list(data.get("unparsed_sections"), "unparsed_sections"),
    }
