import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "shared"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from script_ai_adapter.parser import parse_markdown


REPORT = """
# 摘要
一条室内对话短片。

# 人物 1：林夏
- 服装：未知
- 关系：不明
林夏坐在窗边。

# 场景 1：旧客厅
- 空间结构：不清晰
窗外有雨。

# 镜头 1
- 景别：中景
- 动作：转身
没有可靠时间戳。
"""


def test_parser_keeps_missing_facts_unknown():
    document = parse_markdown(REPORT, project_id="project_001", video="input.mp4", report_path="analysis.md")
    assert document["analysis"]["model"] == "Qwen3-VL-4B"
    assert document["characters"][0]["unknown_fields"]
    assert "服装" in document["characters"][0]["unknown_fields"]
    assert document["shots"][0]["timestamp_precision"] == "unknown"
    assert document["shots"][0]["evidence"][0]["quote"]
    assert document["review_status"] == "pending"


def test_parser_ignores_a_utf8_bom():
    document = parse_markdown("\ufeff" + REPORT.lstrip(), project_id="project_002", report_path="analysis.md")
    assert document["characters"], "BOM must not hide the first heading"
    assert document["unparsed_sections"] == []
