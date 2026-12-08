#!/usr/bin/env python3
"""Run the existing Script AI (Whisper + Qwen3-VL-4B) for one video.

The Film Studio orchestrator launches this script as the ``qwen3_vl`` worker:

    <script-ai-venv>/bin/python scripts/script_ai_worker.py \
        --video /path/in.mp4 \
        --output /data/film-studio/analysis/<project>/<task> \
        --project-id project_xxx

It imports the operator's existing ``web_ui.py`` (which loads Whisper and the
4-bit Qwen3-VL model), runs one analysis, converts the returned Markdown into
the Film Studio report format, and writes ``analysis.json`` so the gateway can
import the document as-is.

Script AI's entry point is version-tolerant: newer builds expose
``analyze_file(...)`` (interval + language + progress callback) and emit a
screenplay plus a ``## 🎬 分镜剧本`` section, while older builds exposed
``analyze_video(...)`` with the ``**🎥 分镜**`` markers. Both layouts are
accepted, so upgrading Script AI does not break the Film Studio pipeline.

Nothing in ``~/AI/ScriptAI`` is modified: this is a wrapper around the
existing entry point, so the same prompts, models, and settings are used.
"""

import argparse
import json
import os
import re
import sys
import time
import traceback
import urllib.error
import urllib.request
from pathlib import Path

FILM_ROOT = Path(__file__).resolve().parents[1]
SCRIPT_AI_APP = Path(os.environ.get("SCRIPT_AI_APP", "/home/admin1/AI/ScriptAI/app"))
MODEL_NAME = os.environ.get("SCRIPT_AI_MODEL", "Qwen3-VL-4B")
DEFAULT_INTERVAL = int(os.environ.get("SCRIPT_AI_FRAME_INTERVAL") or 5)

sys.path.insert(0, str(FILM_ROOT / "shared"))
sys.path.insert(0, str(FILM_ROOT / "script-ai-adapter"))
sys.path.insert(0, str(SCRIPT_AI_APP))

from script_ai_adapter.parser import parse_markdown  # noqa: E402

# New Script AI: "### 分镜 01 · 00:00 - 00:05"; old: "### 🎞️ 00:00 - 00:05".
# Both carry an optional hour field, so the pattern accepts hh:mm:ss too.
SHOT_HEADING = re.compile(
    r"^###.*?(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—~至]\s*(\d{1,2}:\d{2}(?::\d{2})?)"
)
# New Script AI renders each frame as "- **景别**：中景" plus nested "    - 表情：…".
NEW_FIELD = re.compile(r"^-\s*\*\*(.+?)\*\*\s*[:：]\s*(.*)$")
NESTED_FIELD = re.compile(r"^\s+-\s*([^:：]{1,20})[:：]\s*(.*)$")
# A dialogue block labels each line as "**人物1** ｜ 00:07".
SPEAKER_LINE = re.compile(r"^\*\*(.+?)\*\*\s*[｜|]\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*$")
NO_DIALOGUE = re.compile(r"^[>＞]\s*[（(]?\s*(本分镜)?\s*无对白")
# Old Script AI markers.
OLD_FIELD_ACTION = "**🎥 分镜**"
FIELD_DIALOGUE = "**💬 台词**"
SUMMARY_TIME = re.compile(r"\*\*时长\*\*\s*[:：]\s*([0-9.]+)\s*秒")
SUMMARY_DIALOGUE = re.compile(r"\*\*台词\*\*\s*[:：]\s*([0-9]+)\s*句")
SUMMARY_FRAMES = re.compile(r"\*\*分析帧数\*\*\s*[:：]\s*([0-9]+)")
PERSON_PART = re.compile(r"^人物\s*(\d+)\s*[:：]\s*(.+)$")
SCENE_HEADING = re.compile(r"^###\s*场景\s*\d*\s*[:：]\s*(.+?)\s*(?:[（(].*)?$")
SCENE_PLACEHOLDERS = {"无", "未知", "无场景"}
DIALOGUE_HEADING = re.compile(r"^##.*(?:台词|对白)")
SPEAKER_TIME = re.compile(r"^\*\*(.+?)\*\*\s*[｜|]\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*$")
ITEM_FIELD = re.compile(r"^道具\s*[:：]\s*(.+)$")
PEOPLE_ITEMS_HEADING = re.compile(r"^##.*人物.*(?:物品|道具)")
# "、" and ";" enumerate props; a comma usually starts a description.
ITEM_SPLIT = re.compile(r"[、;；]")
ITEM_DESCRIPTION = re.compile(r"[，,]")

# Labels that describe the frame itself; all of them become the shot's action.
ACTION_LABELS = ("人物大小", "人物数量", "说话人物", "场景", "构图", "光影色彩", "画面文字")


class Shot:
    """One shot accumulated from Script AI's Markdown."""

    def __init__(self, start, end):
        self.start = start
        self.end = end
        self.shot_size = ""
        self.action = []
        self.dialogue = []
        self.in_dialogue = False
        self.speaker = ""

    def add_action(self, text):
        text = (text or "").strip()
        if text and text not in self.action:
            self.action.append(text)

    def add_dialogue(self, text):
        text = (text or "").strip()
        if not text:
            return
        line = f"{self.speaker}：{text}" if self.speaker else text
        if line not in self.dialogue:
            self.dialogue.append(line)

    def write(self, index, lines):
        action = "；".join(self.action).strip() or "unknown"
        lines.append(f"# 镜头 {index}")
        lines.append(f"- 时间：{self.start}-{self.end}")
        if self.shot_size:
            lines.append(f"- 景别：{self.shot_size}")
        lines.append(f"- 动作：{action}")
        if self.dialogue:
            lines.append(f"- 对白：{' / '.join(self.dialogue)}")
        lines.append("")


def extract_shots(markdown):
    """Read the shot blocks from either Script AI layout."""
    text = markdown.lstrip("\ufeff")
    lines = text.splitlines()
    # The new document also has "## 📖 剧本" scenes with time ranges. Restrict
    # shot headings to the storyboard section when it exists, otherwise the
    # scene headings would be imported as duplicate shots.
    has_shot_section = any(line.strip().startswith("##") and "分镜" in line for line in lines)
    section = None
    shots = []
    shot = None
    for raw in lines:
        stripped = raw.strip()
        if stripped.startswith("## "):
            section = stripped
            shot = None
            continue
        # Screenplay scenes share the "### …（00:00-00:05）" shape but are not
        # frames; skip them even when no storyboard section is present.
        if stripped.startswith("###") and "场景" in stripped[:8]:
            shot = None
            continue
        heading = SHOT_HEADING.match(stripped)
        in_shot_section = section is not None and "分镜" in section
        if heading and (in_shot_section or not has_shot_section):
            shot = Shot(heading.group(1), heading.group(2))
            shots.append(shot)
            continue
        if shot is None or not stripped or stripped == "---":
            continue
        if FIELD_DIALOGUE in stripped:
            shot.in_dialogue = True
            shot.speaker = ""
            continue
        if OLD_FIELD_ACTION in stripped:
            remainder = stripped.split(OLD_FIELD_ACTION, 1)[1].lstrip(":： ")
            shot.add_action(remainder)
            continue
        if shot.in_dialogue:
            speaker = SPEAKER_LINE.match(stripped)
            if speaker:
                shot.speaker = speaker.group(1).strip()
                continue
            if NO_DIALOGUE.match(stripped):
                continue
            paragraph = stripped
            if paragraph.startswith(">"):
                paragraph = re.sub(r"^[>＞]\s*(\[[^\]]*\]\s*)?", "", paragraph).strip()
            shot.add_dialogue(paragraph)
            continue
        field = NEW_FIELD.match(stripped)
        if field:
            label, value = field.group(1).strip(), field.group(2).strip()
            if label.startswith("景别"):
                shot.shot_size = value
            elif label in ACTION_LABELS or label.startswith("人物"):
                shot.add_action(f"{label}：{value}" if value else label)
            else:
                shot.add_action(f"{label}：{value}" if value else label)
            continue
        nested = NESTED_FIELD.match(raw)
        if nested:
            label, value = nested.group(1).strip(), nested.group(2).strip()
            shot.add_action(f"{label}：{value}" if value else label)
            continue
        shot.add_action(stripped)
    return shots


def convert_report(markdown, *, duration=None):
    """Turn Script AI's Markdown into the report format the parser expects."""
    shots = extract_shots(markdown)
    summary = []
    time_match = SUMMARY_TIME.search(markdown)
    if time_match:
        summary.append(f"时长: {time_match.group(1)} 秒")
    dialogue_match = SUMMARY_DIALOGUE.search(markdown)
    if dialogue_match:
        summary.append(f"台词: {dialogue_match.group(1)} 句")
    frames_match = SUMMARY_FRAMES.search(markdown)
    if frames_match:
        summary.append(f"分析帧数: {frames_match.group(1)}")
    if not summary and duration:
        summary.append(f"视频时长约 {duration} 秒")

    parts = [f"# 摘要\n共 {len(shots)} 个分镜" + (f"｜{'｜'.join(summary)}" if summary else "") + "。\n"]
    for index, shot in enumerate(shots, start=1):
        shot.write(index, parts)
    return "\n".join(parts)


def _progress(percent, stage):
    """Print Script AI progress where the orchestrator's stderr tail can see it."""
    try:
        value = float(percent)
    except (TypeError, ValueError):
        value = 0.0
    print(f"[film-studio] {value:.0f}% {stage}", flush=True)


def extract_title(markdown, default="Script AI 剧本"):
    """Use the document's own H1 as the screenplay title."""
    for line in markdown.splitlines():
        if line.startswith("# "):
            title = re.sub(r"^#\s*", "", line).strip()
            title = re.sub(r"^[^\w\u4e00-\u9fff]+", "", title).strip()
            return title or default
    return default


def extract_screenplay(markdown):
    """Return the ``## 📖 剧本`` section body, excluding the subtitle/shot lists."""
    inside = False
    body = []
    for raw in markdown.lstrip("\ufeff").splitlines():
        stripped = raw.strip()
        if stripped.startswith("## "):
            if inside:
                break
            if "剧本" in stripped and "分镜" not in stripped:
                inside = True
            continue
        if inside:
            body.append(raw)
    return "\n".join(body).strip()


def extract_characters(shots):
    """Collect ``人物 N：<appearance>`` descriptions from the frame analyses."""
    found = {}
    for shot in shots:
        for part in shot.action:
            match = PERSON_PART.match(part.strip())
            if not match:
                continue
            description = match.group(2).strip()
            if not description or description in {"无", "无人物", "无人物。"}:
                continue
            label = f"人物{match.group(1)}"
            if label not in found:
                found[label] = description[:300]
    ordered = sorted(found.items(), key=lambda item: int(item[0][2:]) if item[0][2:].isdigit() else 999)
    return [
        {
            "id": f"character_{index:03d}",
            "name": name,
            "description": description,
            "attributes": {},
            "unknown_fields": [],
            "evidence": [],
            "review_status": "pending",
            "confidence": "unknown",
        }
        for index, (name, description) in enumerate(ordered, 1)
    ]


def extract_scenes(screenplay):
    """Read the screenplay's ``### 场景N：名称（时间）`` headings as locations."""
    names = []
    for line in (screenplay or "").splitlines():
        match = SCENE_HEADING.match(line.strip())
        if not match:
            continue
        name = match.group(1).strip()
        if name and name not in SCENE_PLACEHOLDERS and name not in names:
            names.append(name)
    return [
        {
            "id": f"scene_{index:03d}",
            "name": name,
            "description": "",
            "attributes": {},
            "unknown_fields": [],
            "evidence": [],
            "review_status": "pending",
            "confidence": "unknown",
        }
        for index, name in enumerate(names, 1)
    ]


def extract_dialogues(markdown, shots):
    """Read the ``## 📜 完整台词`` section as speaker/timestamp/text rows.

    Older documents without that section fall back to the dialogue text stored
    on each shot, so the field is always populated.
    """
    inside = False
    dialogues = []
    speaker = "未标注"
    at = None
    for raw in markdown.lstrip("\ufeff").splitlines():
        stripped = raw.strip()
        if stripped.startswith("## "):
            if inside:
                break
            if DIALOGUE_HEADING.match(stripped) and "分镜" not in stripped:
                inside = True
            continue
        if not inside or not stripped or stripped == "---":
            continue
        match = SPEAKER_TIME.match(stripped)
        if match:
            speaker = match.group(1).strip()
            at = match.group(2)
            continue
        dialogues.append({"speaker": speaker, "at": at, "text": stripped})
    if dialogues:
        return dialogues
    for shot in shots:
        for line in shot.dialogue:
            for piece in line.split(" / "):
                name, separator, text = piece.partition("：")
                dialogues.append({
                    "speaker": name.strip() if separator else "未标注",
                    "at": shot.start,
                    "text": (text if separator else piece).strip(),
                })
    return dialogues


def extract_items(shots):
    """Collect ``道具：`` values from the frame analyses as the item list."""
    found = []
    for shot in shots:
        for part in shot.action:
            match = ITEM_FIELD.match(part.strip())
            if not match:
                continue
            value = match.group(1).strip()
            if not value or value in {"无", "无道具", "未知", "无。"}:
                continue
            for piece in ITEM_SPLIT.split(value):
                head = ITEM_DESCRIPTION.split(piece, 1)[0]
                name = head.strip(" 。；;")
                if not name or name in {"无", "无道具", "未知"} or name in found:
                    continue
                found.append(name)
    return [{"name": name, "source": "分镜道具"} for name in found]


def extract_people_items_section(markdown):
    """Keep an explicit ``## 人物物品`` section when the analyzer emits one."""
    inside = False
    body = []
    for raw in markdown.lstrip("\ufeff").splitlines():
        stripped = raw.strip()
        if stripped.startswith("## "):
            if inside:
                break
            inside = bool(PEOPLE_ITEMS_HEADING.match(stripped))
            continue
        if inside and stripped and stripped != "---":
            body.append(stripped)
    return "\n".join(body).strip()


def gateway_base_url():
    """Resolve the gateway this worker should report its finished analysis to."""
    explicit = os.environ.get("FILM_STUDIO_GATEWAY_URL")
    if explicit:
        return explicit.rstrip("/")
    config_path = os.environ.get("FILM_STUDIO_CONFIG")
    if config_path:
        # Read the one key directly: the Script AI venv need not carry PyYAML.
        try:
            text = Path(config_path).read_text(encoding="utf-8")
            match = re.search(r"^\s*public_url:\s*['\"]?([^'\"\s#]+)", text, re.MULTILINE)
            if match:
                return match.group(1).rstrip("/")
        except OSError:
            pass
    return "http://127.0.0.1:8780"


def already_imported(project, task_id):
    """True when this task's analysis document is already on the project."""
    for report in (project or {}).get("analysis_reports") or []:
        if ((report.get("source") or {}).get("task_id")) == task_id:
            return True
    return False


def _http_json(method, url, token, payload=None, timeout=60):
    data = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(url, data=data, method=method)
    request.add_header("Authorization", f"Bearer {token}")
    if data is not None:
        request.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(request, timeout=timeout) as response:
        body = response.read().decode("utf-8")
    return json.loads(body) if body.strip() else {}


def import_into_gateway(document, *, project_id, task_id):
    """Backfill the finished analysis into its project, like the UI import does.

    The worker already lives on the GPU server and inherits the gateway token
    from the orchestrator's environment, so no manual JSON round-trip is
    needed. A failure here never fails the analysis task: the files stay in the
    output directory for a manual import.
    """
    if os.environ.get("FILM_STUDIO_IMPORT_ANALYSIS", "1") == "0":
        return {"imported": False, "reason": "disabled by FILM_STUDIO_IMPORT_ANALYSIS=0"}
    token = os.environ.get("FILM_STUDIO_API_TOKEN")
    if not token:
        return {"imported": False, "reason": "FILM_STUDIO_API_TOKEN is not set"}
    base = gateway_base_url()
    try:
        project = _http_json("GET", f"{base}/api/projects/{project_id}", token)
        if already_imported(project, task_id):
            return {"imported": True, "reason": "already imported"}
        _http_json("POST", f"{base}/api/projects/{project_id}/analysis", token, document)
        return {"imported": True, "gateway": base}
    except Exception as exc:  # noqa: BLE001 - analysis is still valid without the import
        return {"imported": False, "reason": f"{type(exc).__name__}: {exc}"}


def import_screenplay_into_gateway(*, project_id, task_id, title, body):
    """Save Script AI's screenplay as a new project version when it changed.

    Like the analysis import this is best-effort: a locked/approved screenplay
    or an unreachable gateway leaves the markdown in the task directory.
    """
    if not (body or "").strip():
        return {"imported": False, "reason": "Script AI produced no screenplay section"}
    if os.environ.get("FILM_STUDIO_IMPORT_ANALYSIS", "1") == "0":
        return {"imported": False, "reason": "disabled by FILM_STUDIO_IMPORT_ANALYSIS=0"}
    token = os.environ.get("FILM_STUDIO_API_TOKEN")
    if not token:
        return {"imported": False, "reason": "FILM_STUDIO_API_TOKEN is not set"}
    base = gateway_base_url()
    author = f"Script AI ({task_id})"
    try:
        project = _http_json("GET", f"{base}/api/projects/{project_id}", token)
        existing = project.get("screenplays") or []
        if any((item.get("author") or "") == author for item in existing):
            return {"imported": True, "reason": "already imported"}
        if existing and (existing[-1].get("body") or "").strip() == (body or "").strip():
            return {"imported": True, "reason": "identical to the latest version"}
        saved = _http_json(
            "PUT", f"{base}/api/projects/{project_id}/screenplay", token,
            {"title": title, "body": body, "author": author},
        )
        return {
            "imported": True,
            "version": saved.get("version"),
            "screenplay_id": saved.get("screenplay_id"),
        }
    except Exception as exc:  # noqa: BLE001 - the analysis import still stands
        return {"imported": False, "reason": f"{type(exc).__name__}: {exc}"}


def run_analysis(web_ui, video):
    """Call whichever Script AI entry point this build exposes."""
    if hasattr(web_ui, "analyze_file"):
        interval = DEFAULT_INTERVAL
        try:
            interval = int(web_ui.current_interval_value())
        except Exception:  # noqa: BLE001 - a missing helper keeps the default
            pass
        language = os.environ.get("SCRIPT_AI_LANGUAGE") or None
        task_id = int(time.time()) % 100000
        markdown, stats = web_ui.analyze_file(
            str(video), interval, language, task_id, _progress, time.time(), with_script=True,
        )
        return markdown, stats or {}
    if hasattr(web_ui, "analyze_video"):
        markdown, _script_path = web_ui.analyze_video(str(video), progress=_progress)
        return markdown, {}
    raise RuntimeError(
        "Script AI exposes neither analyze_file() nor analyze_video(); "
        "check SCRIPT_AI_APP and the web_ui.py entry points.",
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--video", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--project-id", required=True)
    parser.add_argument("--timeout", type=float, default=None)
    args = parser.parse_args()

    video = Path(args.video).expanduser()
    if not video.is_file():
        print(json.dumps({"error": f"video not found: {video}"}), flush=True)
        return 2
    output = Path(args.output).expanduser()
    output.mkdir(parents=True, exist_ok=True)

    print(f"[film-studio] loading Script AI models for {video}", flush=True)
    import web_ui  # noqa: E402 - loads Whisper and the 4-bit Qwen model

    print("[film-studio] analyzing video", flush=True)
    try:
        markdown, stats = run_analysis(web_ui, video)
    except Exception:  # noqa: BLE001 - report the traceback, then fail the task
        traceback.print_exc()
        return 1

    document_stats = {
        "duration": stats.get("duration"),
        "frames": stats.get("frames"),
        "dialogues": stats.get("dialogues"),
    }
    shot_objects = extract_shots(markdown)
    screenplay_body = extract_screenplay(markdown)
    screenplay_title = extract_title(markdown)
    characters = extract_characters(shot_objects)
    scenes = extract_scenes(screenplay_body)
    dialogues = extract_dialogues(markdown, shot_objects)
    items = extract_items(shot_objects)
    people_items_text = extract_people_items_section(markdown)

    report = convert_report(markdown, duration=document_stats["duration"])
    report_path = output / "report.md"
    report_path.write_text(report, encoding="utf-8")
    # The raw Script AI document is kept beside the converted report so an
    # operator can inspect the original screenplay without re-running the GPU.
    (output / "script_ai.md").write_text(markdown, encoding="utf-8")
    if screenplay_body:
        (output / "screenplay.md").write_text(screenplay_body, encoding="utf-8")

    document = parse_markdown(
        report,
        project_id=args.project_id,
        video=str(video),
        report_path=str(report_path),
        model=MODEL_NAME,
    )
    # The four analysis fields: screenplay, dialogue, characters/items, shots.
    document["characters"] = characters
    document["scenes"] = scenes
    document["dialogues"] = dialogues
    document["items"] = items
    if people_items_text:
        document["people_items_text"] = people_items_text
    document["decomposition"] = {
        "screenplay": {"title": screenplay_title, "body_chars": len(screenplay_body)} if screenplay_body else None,
        "dialogues": len(dialogues),
        "characters": len(characters),
        "items": len(items),
        "shots": len(document.get("shots") or []),
    }
    # The output directory is named after the orchestrator task, which makes the
    # import idempotent across a retry of the same task.
    task_id = Path(args.output).expanduser().resolve().name
    document["task_id"] = task_id
    document.setdefault("source", {})["task_id"] = task_id
    analysis_path = output / "analysis.json"
    analysis_path.write_text(json.dumps(document, ensure_ascii=False, indent=2), encoding="utf-8")

    import_result = import_into_gateway(document, project_id=args.project_id, task_id=task_id)
    if not import_result.get("imported"):
        print(
            f"[film-studio] analysis left for a manual import: {import_result.get('reason')}",
            flush=True,
        )
    screenplay_result = import_screenplay_into_gateway(
        project_id=args.project_id,
        task_id=task_id,
        title=screenplay_title,
        body=screenplay_body,
    )

    print(json.dumps({
        "analysis_path": str(analysis_path),
        "report_path": str(report_path),
        "script_ai_path": str(output / "script_ai.md"),
        "screenplay_path": str(output / "screenplay.md") if screenplay_body else None,
        "shots": len(document.get("shots") or []),
        "characters": len(characters),
        "scenes": len(scenes),
        "items": len(items),
        "decomposed_dialogues": len(dialogues),
        "gateway_import": import_result,
        "screenplay_import": screenplay_result,
        **document_stats,
    }, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    # Torch/CUDA and Gradio can leave non-daemon threads that keep the
    # interpreter alive after the work is done. The orchestrator holds the GPU
    # lock until this process exits, so leave immediately once output is
    # flushed instead of waiting on interpreter shutdown.
    try:
        exit_code = main()
    except Exception:  # noqa: BLE001 - the orchestrator reads stderr for the reason
        traceback.print_exc()
        exit_code = 1
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(exit_code)
