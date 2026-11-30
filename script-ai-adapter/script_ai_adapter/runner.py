"""Launch the existing Script AI process without replacing its environment."""

import json
import subprocess
from pathlib import Path

from film_studio.errors import FilmError
from film_studio.ids import file_sha256

from .parser import parse_markdown


class ScriptAIAdapter:
    def __init__(self, config):
        self.config = config

    def inventory(self):
        paths = self.config["paths"]
        command = paths.get("script_ai_command") or []
        root = paths.get("script_ai_root")
        python = paths.get("script_ai_python")
        return {
            "configured": bool(command and root and python),
            "backend": self.config["script_ai"].get("backend"),
            "precision": self.config["script_ai"].get("precision"),
            "model": self.config["script_ai"].get("model_name"),
            "root_exists": bool(root) and Path(root).is_dir(),
            "python_exists": bool(python) and Path(python).exists(),
            "command": command,
            "pending": [
                item for item, ok in {
                    "script_ai_root": bool(root),
                    "script_ai_python": bool(python),
                    "script_ai_command": bool(command),
                    "backend": self.config["script_ai"].get("backend") not in {None, "pending_inventory"},
                    "precision": self.config["script_ai"].get("precision") not in {None, "pending_inventory"},
                }.items() if not ok
            ],
        }

    def run(self, *, project_id, video_path, output_dir, timeout=None):
        inventory = self.inventory()
        if not inventory["configured"]:
            raise FilmError(
                "script_ai_unconfigured",
                "Script AI command is not inventoried; refusing to guess a launch command",
                status_code=409,
                details={"pending": inventory["pending"]},
            )
        video = Path(video_path)
        if not video.is_file():
            raise FilmError("video_missing", "source video does not exist", status_code=400)
        out = Path(output_dir)
        out.mkdir(parents=True, exist_ok=True)
        argv = list(self.config["paths"]["script_ai_command"]) + ["--video", str(video), "--output", str(out)]
        proc = subprocess.run(
            argv,
            cwd=self.config["paths"]["script_ai_root"],
            capture_output=True,
            text=True,
            timeout=timeout or self.config["script_ai"].get("task_timeout_seconds") or 7200,
            check=False,
        )
        if proc.returncode != 0:
            raise FilmError("script_ai_failed", (proc.stderr or proc.stdout or "Script AI failed")[:2000], status_code=502)
        report = self._find_report(out)
        parsed = parse_markdown(report.read_text(encoding="utf-8"), project_id=project_id, video=str(video), report_path=str(report))
        parsed["source"]["sha256"] = file_sha256(video)
        (out / "analysis.json").write_text(json.dumps(parsed, ensure_ascii=False, indent=2), encoding="utf-8")
        return parsed

    def parse_existing(self, *, project_id, report_path, video_path=None):
        report = Path(report_path)
        if not report.is_file():
            raise FilmError("report_missing", "analysis report does not exist", status_code=400)
        return parse_markdown(
            report.read_text(encoding="utf-8"),
            project_id=project_id,
            video=video_path,
            report_path=str(report),
            model=self.config["script_ai"].get("model_name") or "Qwen3-VL-4B",
        )

    def _find_report(self, output_dir):
        candidates = sorted(output_dir.glob("*.md"))
        if not candidates:
            raise FilmError("report_missing", "Script AI exited without a Markdown report", status_code=502)
        return candidates[0]
