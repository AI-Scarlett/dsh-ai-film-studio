import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from installer.detect import install_plan
from installer.requirements import version_ok


def test_python_version_comparison():
    assert version_ok("Python 3.11.4", "3.11")
    assert not version_ok("Python 3.9.6", "3.11")


def test_install_plan_never_downloads_models():
    report = {
        "results": [
            {"id": "ffmpeg", "required": True, "status": "missing", "install": {"apt_install": ["sudo", "apt-get", "install", "-y", "ffmpeg"]}},
            {"id": "qwen3_vl_4b", "required": True, "status": "missing", "install": {"manual": "point at existing weights"}},
            {"id": "minimax_h3", "required": True, "status": "missing", "install": {"manual": "keep existing weights"}},
        ]
    }
    plan = install_plan(report)
    rendered = " ".join(" ".join(command["argv"]) for command in plan["commands"])
    assert "ffmpeg" in rendered
    assert "huggingface" not in rendered.lower()
    assert plan["automatic_model_download"] is False
    assert {item["id"] for item in plan["manual"]} == {"qwen3_vl_4b", "minimax_h3"}
