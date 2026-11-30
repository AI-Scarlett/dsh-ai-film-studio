import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "shared"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest

from film_studio.errors import FilmError

from cpu_worker.ffmpeg_editor import argv_for_plan, build_concat_plan


def test_unapproved_clip_cannot_export():
    with pytest.raises(FilmError) as caught:
        build_concat_plan([{"shot_id": "s1", "path": "a.mp4", "review_status": "pending"}], output="out.mp4")
    assert caught.value.code == "review_required"


def test_plan_uses_argv_not_shell():
    plan = build_concat_plan([{"shot_id": "s1", "path": "a.mp4", "review_status": "approved"}], output="out.mp4", subtitles="1\n00:00:00,000 --> 00:00:01,000\n你好\n")
    argv = argv_for_plan(plan)
    assert argv[0] == "ffmpeg"
    assert "-f" in argv and "concat" in argv
    assert not any(";" in part or "&&" in part for part in argv)
