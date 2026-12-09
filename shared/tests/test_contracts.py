import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest

from film_studio.errors import FilmError
from film_studio.schema import analysis_document
from film_studio.workflow import transition


def test_unknown_timestamp_is_not_invented():
    document = analysis_document({
        "project_id": "project_001",
        "source": {"video": "in.mp4"},
        "analysis": {"summary": "seen"},
        "shots": [{"name": "开场", "description": "人物走进房间"}],
    })
    assert document["shots"][0]["timestamp_precision"] == "unknown"
    assert document["shots"][0]["start_seconds"] is None


def test_skip_requires_reason():
    with pytest.raises(FilmError) as caught:
        transition("draft", "skipped")
    assert caught.value.code == "skip_not_recorded"


def test_approved_content_can_lock():
    assert transition("draft", "pending_review") == "pending_review"
    assert transition("pending_review", "approved") == "approved"
    assert transition("approved", "locked") == "locked"


def test_character_entity_preserves_ethnicity_and_cultural_style():
    document = analysis_document({
        "project_id": "project_001",
        "source": {"kind": "screenplay"},
        "analysis": {"summary": "test"},
        "characters": [{
            "name": "塔里克",
            "ethnicity": " 中东 / 阿拉伯裔 ",
            "cultural_style": " 现代都市商务 ",
        }],
    })
    assert document["characters"][0]["ethnicity"] == "中东 / 阿拉伯裔"
    assert document["characters"][0]["cultural_style"] == "现代都市商务"
