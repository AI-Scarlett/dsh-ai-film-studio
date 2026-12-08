import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "shared"))
sys.path.insert(0, str(ROOT / "script-ai-adapter"))
sys.path.insert(0, str(ROOT / "scripts"))

import script_ai_worker as worker  # noqa: E402
from script_ai_adapter.parser import parse_markdown  # noqa: E402
from script_ai_worker import (  # noqa: E402
    already_imported,
    convert_report,
    extract_characters,
    extract_dialogues,
    extract_items,
    extract_people_items_section,
    extract_scenes,
    extract_screenplay,
    extract_shots,
    gateway_base_url,
    import_into_gateway,
    import_screenplay_into_gateway,
)

SCRIPT_AI_MARKDOWN = """# 🎬 视频剧本还原

**时长**: 12.00 秒 | **总台词数**: 1 句

---

### 🎞️ 00:00 - 00:05

**🎥 分镜**: 中景，一个人站在窗边，光线偏冷。

**💬 台词**:
> [00:01] 你看，外面的雨停了。

---

### 🎞️ 00:05 - 00:12

**🎥 分镜**: 特写，手推开窗。
多行描述会合并。

**💬 台词**:
> （无对白，纯环境音）

---
"""


def test_script_ai_markdown_becomes_parseable_report():
    report = convert_report(SCRIPT_AI_MARKDOWN)
    document = parse_markdown(report, project_id="project_001", video="in.mp4", report_path="report.md")
    assert len(document["shots"]) == 2
    first, second = document["shots"]
    assert first["shot_size"] == "unknown"
    assert first["start_seconds"] == 0
    assert first["end_seconds"] == 5
    assert "窗边" in first["action"]
    assert "雨停了" in first["dialogue"]
    assert second["end_seconds"] == 12
    assert "多行描述会合并" in second["action"]
    assert second["dialogue"] == ""


def test_report_without_shot_headings_still_parses():
    document = parse_markdown(convert_report("# 🎬 视频剧本还原\n**时长**: 3 秒\n"), project_id="p", report_path="r.md")
    assert document["shots"] == []
    assert "3 秒" in document["analysis"]["summary"]


# The 2026-12 Script AI layout: a polished screenplay plus a storyboard
# section. Only the storyboard section describes frames; the screenplay scene
# headings also carry time ranges and must not become duplicate shots.
SCRIPT_AI_SCREENPLAY_MARKDOWN = """# 🎬 视频剧本还原

**任务**: #11 | **时长**: 34.38 秒 | **抽帧间隔**: 每 5 秒 | **分析帧数**: 2 | **台词**: 18 句 | **台词语言**: 中文 | **耗时**: 59.8秒

---

## 📖 剧本

### 场景1：火锅店（00:00-00:05）

女性双手交叠桌前，微笑凝视男性。

**人物1**（00:00）：我就说吧

---

## 📜 完整台词

**人物1** ｜ 00:00
我就说吧

**人物2** ｜ 00:07
吃什么呢 给我尝尝

---

## 🎬 分镜剧本

### 分镜 01 · 00:00 - 00:05

- **景别**：中景
- **人物大小**：半身
- **人物数量**：2
- **说话人物**：人物1
- **人物 1**：女性
    - 表情：微笑
    - 道具：黑色手机、一袋“花椒干”调料
- **场景**：火锅店
- **构图**：对称
- **光影色彩**：暖黄
- **画面文字**：无

**💬 台词**

**人物1** ｜ 00:00
我就说吧

---

### 分镜 02 · 00:05 - 00:10

- **景别**：特写
- **人物数量**：1
- **说话人物**：人物2
- **场景**：办公室

**💬 台词**

**人物2** ｜ 00:07
吃什么呢 给我尝尝

---
"""


def test_screenplay_layout_keeps_only_storyboard_shots():
    report = convert_report(SCRIPT_AI_SCREENPLAY_MARKDOWN)
    document = parse_markdown(report, project_id="project_001", video="in.mp4", report_path="report.md")
    assert len(document["shots"]) == 2
    first, second = document["shots"]
    assert (first["start_seconds"], first["end_seconds"]) == (0, 5)
    assert first["shot_size"] == "中景"
    assert "场景：火锅店" in first["action"]
    assert "女性" in first["action"]
    assert "表情：微笑" in first["action"]
    assert "我就说吧" in first["dialogue"]
    assert "人物1" in first["dialogue"]
    assert (second["start_seconds"], second["end_seconds"]) == (5, 10)
    assert second["shot_size"] == "特写"
    assert "吃什么呢" in second["dialogue"]
    assert "人物2" in second["dialogue"]
    summary = document["analysis"]["summary"]
    assert "34.38" in summary
    assert "18" in summary


def test_screenplay_scene_headings_are_not_shots():
    # A screenplay-only document (no storyboard section) must not turn its
    # scene headings into frames.
    text = SCRIPT_AI_SCREENPLAY_MARKDOWN.split("## 🎬 分镜剧本")[0]
    report = convert_report(text)
    document = parse_markdown(report, project_id="p", report_path="r.md")
    assert document["shots"] == []


def test_gateway_import_is_idempotent_per_task():
    project = {"analysis_reports": [{"source": {"task_id": "task_1"}}, {"source": {}}]}
    assert already_imported(project, "task_1") is True
    assert already_imported(project, "task_2") is False
    assert already_imported({}, "task_1") is False


def test_gateway_import_without_token_is_a_soft_skip(monkeypatch):
    monkeypatch.delenv("FILM_STUDIO_API_TOKEN", raising=False)
    monkeypatch.delenv("FILM_STUDIO_IMPORT_ANALYSIS", raising=False)
    result = import_into_gateway({"project_id": "p"}, project_id="p", task_id="task_1")
    assert result["imported"] is False
    assert "FILM_STUDIO_API_TOKEN" in result["reason"]


def test_gateway_import_can_be_disabled(monkeypatch):
    monkeypatch.setenv("FILM_STUDIO_API_TOKEN", "token")
    monkeypatch.setenv("FILM_STUDIO_IMPORT_ANALYSIS", "0")
    result = import_into_gateway({"project_id": "p"}, project_id="p", task_id="task_1")
    assert result["imported"] is False
    assert "disabled" in result["reason"]


def test_gateway_url_prefers_the_environment(monkeypatch):
    monkeypatch.setenv("FILM_STUDIO_GATEWAY_URL", "http://10.0.0.5:8780/")
    assert gateway_base_url() == "http://10.0.0.5:8780"


def test_gateway_url_reads_public_url_from_the_config(tmp_path, monkeypatch):
    config = tmp_path / "film-studio.yaml"
    config.write_text(
        "service:\n  host: 127.0.0.1\n  public_url: http://100.1.2.3:8780\n",
        encoding="utf-8",
    )
    monkeypatch.delenv("FILM_STUDIO_GATEWAY_URL", raising=False)
    monkeypatch.setenv("FILM_STUDIO_CONFIG", str(config))
    assert gateway_base_url() == "http://100.1.2.3:8780"


def test_screenplay_section_is_extracted_without_the_subtitle_list():
    screenplay = extract_screenplay(SCRIPT_AI_SCREENPLAY_MARKDOWN)
    assert "场景1：火锅店" in screenplay
    assert "我就说吧" in screenplay
    assert "完整台词" not in screenplay
    assert "分镜剧本" not in screenplay


def test_characters_and_scenes_are_derived_from_the_document():
    shots = extract_shots(SCRIPT_AI_SCREENPLAY_MARKDOWN)
    characters = extract_characters(shots)
    assert [item["name"] for item in characters] == ["人物1"]
    assert "女性" in characters[0]["description"]
    scenes = extract_scenes(extract_screenplay(SCRIPT_AI_SCREENPLAY_MARKDOWN))
    assert [item["name"] for item in scenes] == ["火锅店"]


def test_scene_placeholders_are_skipped():
    assert extract_scenes("### 场景1：无（00:00-00:05）") == []


def test_dialogues_are_extracted_from_the_subtitle_section():
    shots = extract_shots(SCRIPT_AI_SCREENPLAY_MARKDOWN)
    dialogues = extract_dialogues(SCRIPT_AI_SCREENPLAY_MARKDOWN, shots)
    assert dialogues[0] == {"speaker": "人物1", "at": "00:00", "text": "我就说吧"}
    assert any(item["text"].startswith("吃什么呢") for item in dialogues)
    assert any(item["speaker"] == "人物2" for item in dialogues)


def test_dialogues_fall_back_to_shot_text_without_a_subtitle_section():
    shots = extract_shots(SCRIPT_AI_MARKDOWN)
    dialogues = extract_dialogues(SCRIPT_AI_MARKDOWN, shots)
    assert any("雨停了" in item["text"] for item in dialogues)
    assert dialogues[0]["at"] == "00:00"


def test_items_are_collected_from_shot_props():
    shots = extract_shots(SCRIPT_AI_SCREENPLAY_MARKDOWN)
    items = extract_items(shots)
    assert [item["name"] for item in items] == ["黑色手机", "一袋“花椒干”调料"]
    assert items[0]["source"] == "分镜道具"


def test_item_descriptions_after_a_comma_are_dropped():
    markdown = """## 🎬 分镜剧本

### 分镜 01 · 00:00 - 00:05

- **人物 1**：猫
    - 道具：黑色手机，屏幕显示猫的自拍画面、一袋“花椒干”调料

**💬 台词**

> （本分镜无对白）
"""
    shots = extract_shots(markdown)
    assert [item["name"] for item in extract_items(shots)] == ["黑色手机", "一袋“花椒干”调料"]


def test_people_and_items_section_is_kept_when_present():
    text = SCRIPT_AI_SCREENPLAY_MARKDOWN + "\n## 🎭 人物物品\n\n- 人物1：女性\n- 物品：手机\n"
    assert "人物1：女性" in extract_people_items_section(text)
    assert extract_people_items_section(SCRIPT_AI_SCREENPLAY_MARKDOWN) == ""


def test_screenplay_import_is_skipped_without_a_token(monkeypatch):
    monkeypatch.delenv("FILM_STUDIO_API_TOKEN", raising=False)
    result = import_screenplay_into_gateway(project_id="p", task_id="task_1", title="t", body="内景")
    assert result["imported"] is False
    assert "FILM_STUDIO_API_TOKEN" in result["reason"]


def test_screenplay_import_skips_an_identical_latest_version(monkeypatch):
    monkeypatch.setenv("FILM_STUDIO_API_TOKEN", "token")
    calls = []

    def fake_http(method, url, token, payload=None, timeout=60):
        calls.append(method)
        return {"screenplays": [{"author": "user", "body": "内景\n\n第一场"}]}

    monkeypatch.setattr(worker, "_http_json", fake_http)
    result = import_screenplay_into_gateway(project_id="p", task_id="task_1", title="t", body="内景\n\n第一场")
    assert result["imported"] is True
    assert "identical" in result["reason"]
    assert calls == ["GET"]


def test_screenplay_import_saves_a_new_version_when_changed(monkeypatch):
    monkeypatch.setenv("FILM_STUDIO_API_TOKEN", "token")
    calls = []

    def fake_http(method, url, token, payload=None, timeout=60):
        calls.append(method)
        if method == "GET":
            return {"screenplays": [{"author": "user", "body": "旧稿"}]}
        return {"version": 2, "screenplay_id": "screenplay_002"}

    monkeypatch.setattr(worker, "_http_json", fake_http)
    result = import_screenplay_into_gateway(project_id="p", task_id="task_1", title="新稿", body="新内容")
    assert result["imported"] is True
    assert result["version"] == 2
    assert calls == ["GET", "PUT"]
