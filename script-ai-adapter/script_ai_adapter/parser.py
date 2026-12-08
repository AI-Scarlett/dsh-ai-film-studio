"""Convert Script AI Markdown into the project analysis schema.

The parser extracts only headings and labeled facts that are present. Missing
clothing, relationships, spatial layout, and timestamps stay unknown.
"""

import re

from film_studio.schema import analysis_document


HEADING = re.compile(r"^(#{1,4})\s+(.+?)\s*$")
FIELD = re.compile(r"^[-*]\s*([^:：]{1,40})[:：]\s*(.+)$")
TIMESTAMP = re.compile(r"(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?")
SECTION_KIND = {
    "人物": "characters",
    "角色": "characters",
    "场景": "scenes",
    "地点": "scenes",
    "镜头": "shots",
    "分镜": "shots",
    "摘要": "summary",
    "总结": "summary",
}


def parse_markdown(text, *, project_id, video=None, report_path=None, model="Qwen3-VL-4B"):
    # Windows tools sometimes write a UTF-8 BOM; it would hide the first heading.
    text = text.lstrip("\ufeff")
    sections = _sections(text)
    characters, scenes, shots = [], [], []
    summary_parts = []
    unparsed = []
    evidence = []
    for section in sections:
        kind = _kind(section["title"])
        if kind == "summary":
            summary_parts.append(section["body"].strip())
            continue
        if kind is None:
            if section["body"].strip():
                unparsed.append({"title": section["title"], "excerpt": section["body"].strip()[:500]})
            continue
        item = _entity_from_section(section, kind)
        if kind == "characters":
            characters.append(item)
        elif kind == "scenes":
            scenes.append(item)
        else:
            shots.append(item)
        evidence.extend(item["evidence"])
    document = {
        "project_id": project_id,
        "source": {"video": video, "analysis_report": report_path, "pdf_report": None},
        "analysis": {
            "model": model,
            "status": "completed",
            "summary": "\n\n".join(part for part in summary_parts if part),
            "duration_seconds": None,
        },
        "characters": characters,
        "scenes": scenes,
        "shots": shots,
        "evidence": evidence,
        "review_status": "pending",
        "unparsed_sections": unparsed,
    }
    return analysis_document(document)


def _sections(text):
    sections = []
    current = {"level": 0, "title": "preamble", "body_lines": []}
    for line in text.splitlines():
        match = HEADING.match(line)
        if match:
            sections.append(_close(current))
            current = {"level": len(match.group(1)), "title": match.group(2).strip(), "body_lines": []}
        else:
            current["body_lines"].append(line)
    sections.append(_close(current))
    return [section for section in sections if section["title"] != "preamble" or section["body"].strip()]


def _close(section):
    return {"level": section["level"], "title": section["title"], "body": "\n".join(section["body_lines"]).strip()}


def _kind(title):
    for key, kind in SECTION_KIND.items():
        if key in title:
            return kind
    lowered = title.lower()
    if "character" in lowered:
        return "characters"
    if "scene" in lowered or "location" in lowered:
        return "scenes"
    if "shot" in lowered:
        return "shots"
    if "summary" in lowered:
        return "summary"
    return None


def _entity_from_section(section, kind):
    fields = {}
    prose = []
    for line in section["body"].splitlines():
        match = FIELD.match(line.strip())
        if match:
            fields[match.group(1).strip()] = match.group(2).strip()
        elif line.strip():
            prose.append(line.strip())
    name = fields.get("名称") or fields.get("姓名") or fields.get("name") or section["title"]
    start, end, precision = _timestamps(fields, section["body"])
    evidence = []
    if section["body"].strip():
        evidence.append({
            "source": "analysis_report",
            "quote": section["body"].strip()[:1000],
            "start_seconds": start,
            "end_seconds": end,
            "timestamp_precision": precision,
            "confidence": fields.get("置信度") or fields.get("confidence") or "unknown",
        })
    item = {
        "name": _clean_title(name),
        "description": fields.get("描述") or fields.get("description") or "\n".join(prose),
        "attributes": fields,
        "unknown_fields": _unknowns(fields, kind),
        "evidence": evidence,
        "review_status": "pending",
        "confidence": fields.get("置信度") or "unknown",
    }
    if kind == "shots":
        item.update({
            "start_seconds": start,
            "end_seconds": end,
            "timestamp_precision": precision,
            "shot_size": fields.get("景别") or fields.get("shot_size") or "unknown",
            "camera": fields.get("机位") or fields.get("camera") or "unknown",
            "movement": fields.get("运动") or fields.get("运镜") or "unknown",
            "action": fields.get("动作") or fields.get("action") or "unknown",
            "dialogue": fields.get("对白") or fields.get("dialogue") or "",
            "audio": fields.get("音效") or fields.get("audio") or "unknown",
            "duration_seconds": _seconds(fields.get("时长") or fields.get("duration")),
        })
    return item


def _clean_title(title):
    return re.sub(r"^(人物|角色|场景|地点|镜头|分镜)\s*\d*\s*[:：-]?\s*", "", title).strip() or title


def _unknowns(fields, kind):
    expected = {
        "characters": ["服装", "关系", "年龄"],
        "scenes": ["空间结构", "时间", "光线"],
        "shots": ["时间戳", "景别", "机位"],
    }[kind]
    missing = []
    for label in expected:
        value = fields.get(label)
        if value is None or value.strip().lower() in {"", "未知", "不明", "unknown", "n/a"}:
            missing.append(label)
    return missing


def _timestamps(fields, body):
    raw = fields.get("时间") or fields.get("时间戳") or fields.get("timestamp")
    if not raw:
        match = TIMESTAMP.search(body)
        raw = match.group(0) if match else None
        if raw is None:
            return None, None, "unknown"
    parts = TIMESTAMP.findall(raw)
    if not parts:
        return None, None, "unknown"
    start = _from_parts(parts[0])
    end = _from_parts(parts[1]) if len(parts) > 1 else None
    return start, end, "report_text"


def _from_parts(parts):
    hours, minutes, seconds, millis = parts
    total = int(hours or 0) * 3600 + int(minutes) * 60 + int(seconds)
    if millis:
        total += int(millis) / 1000
    return total


def _seconds(value):
    if value is None:
        return None
    match = re.search(r"(\d+(?:\.\d+)?)", value)
    return float(match.group(1)) if match else None
