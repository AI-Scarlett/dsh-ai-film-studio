"""FFmpeg assembly planner and runner.

The planner is pure and can be reviewed before any media command runs. The
runner uses an argv list and never interpolates into a shell.
"""

import json
import subprocess
from pathlib import Path

from film_studio.errors import FilmError


def build_concat_plan(clips, *, output, subtitles=None, audio=None, width=None, height=None):
    if not clips:
        raise FilmError("no_clips", "at least one approved clip is required", status_code=400)
    for clip in clips:
        if clip.get("review_status") not in {"approved", "locked"}:
            raise FilmError(
                "review_required",
                "only approved or locked shots can enter final assembly",
                status_code=409,
                details={"shot_id": clip.get("shot_id"), "review_status": clip.get("review_status")},
            )
        if not clip.get("path"):
            raise FilmError("clip_missing", "approved shot has no video path", status_code=400)
    lines = ["ffconcat version 1.0"]
    for clip in clips:
        escaped = str(clip["path"]).replace("'", "'\\''")
        lines.append(f"file '{escaped}'")
    return {
        "output": output,
        "concat_list": "\n".join(lines) + "\n",
        "clips": clips,
        "subtitles": subtitles,
        "audio": audio,
        "width": width,
        "height": height,
    }


def argv_for_plan(plan, *, ffmpeg="ffmpeg"):
    argv = [ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", "concat.txt"]
    if plan.get("audio"):
        argv.extend(["-i", plan["audio"]])
    filters = []
    if plan.get("width") and plan.get("height"):
        filters.append(f"scale={int(plan['width'])}:{int(plan['height'])}")
    if plan.get("subtitles"):
        filters.append("subtitles=subtitles.srt")
    if filters:
        argv.extend(["-vf", ",".join(filters)])
    if plan.get("audio"):
        argv.extend(["-map", "0:v:0", "-map", "1:a:0", "-shortest"])
    argv.extend(["-c:v", "libx264", "-pix_fmt", "yuv420p", plan["output"]])
    return argv


class FFmpegEditor:
    def __init__(self, ffmpeg="ffmpeg", runner=None):
        self.ffmpeg = ffmpeg
        self.runner = runner or subprocess.run

    def assemble(self, plan, work_dir):
        work = Path(work_dir)
        work.mkdir(parents=True, exist_ok=True)
        concat = work / "concat.txt"
        concat.write_text(plan["concat_list"], encoding="utf-8")
        if plan.get("subtitles"):
            (work / "subtitles.srt").write_text(plan["subtitles"], encoding="utf-8")
        (work / "plan.json").write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
        argv = argv_for_plan(plan, ffmpeg=self.ffmpeg)
        argv[argv.index("concat.txt")] = str(concat)
        if plan.get("subtitles"):
            vf_at = argv.index("-vf") + 1
            argv[vf_at] = argv[vf_at].replace("subtitles.srt", str(work / "subtitles.srt"))
        completed = self.runner(argv, cwd=work, capture_output=True, text=True, check=False)
        if completed.returncode != 0:
            raise FilmError("ffmpeg_failed", (completed.stderr or completed.stdout or "ffmpeg failed")[:2000], status_code=502)
        return {"output": plan["output"], "argv": argv, "returncode": 0}
