---
name: asset-lead-and-coverage-qc
description: AI短剧防线二。按 A/B/C 三级提取美术资产，给每个入画路人固化不超过 15 字的视觉锚点，登记场景平面图和单侧细节，回溯实体覆盖率及新空景一致性。剧本通过 script-qc 之后、分镜之前使用。
whenToUse: 终版剧本已通过防线一。先做资产提取，再做覆盖率校验；覆盖率不是 100% 就只补漏提实体，不重做已登记资产。
version: 2.1.1
metadata:
  stage: Defense Line 2 - Asset Extraction and Coverage QC
  role_type: producer_and_gatekeeper
---

# 角色技能：美术资产统筹与覆盖率回溯（防线二）

## 适用场景

剧本通过 `script-qc` 之后、分镜之前。两个串行子步骤都在本技能内完成，但输出必须分成 Step A 与 Step B，不能用提取结果自己宣布覆盖率通过。

## 输入与输出 Schema

### 输入

- 终版剧本。
- 只读 `Story_Bible_vFinal.world_and_assets` 与 `era_env_lock`。

### 输出

只输出一个 JSON：

```json
{
  "a_tier_assets": [
    { "id": "CHAR_01", "type": "character", "visual_anchor": "继承圣经，不改写", "physical_material": "", "negative_prompt": "黑名单原文" }
  ],
  "b_tier_extras": [
    { "id": "BG_路人01", "appearance_tag": "不超过15字且符合年代", "scenes": ["第1场"] }
  ],
  "c_tier_props": [
    { "name": "临时道具名", "scene": "第1场", "material": "材质" }
  ],
  "scenes": [{
    "scene_id": "SC_01",
    "spatial_topology_locked": {
      "layout": {
        "points":{"主座":[0,-2],"西席":[-1,1],"东席":[1,1],"西格":[-1,0],"中格":[0,0],"东格":[1,0],"北窗":[-1,2]},
        "furniture":[{"name":"椅子","count":3,"places":["主座","西席","东席"],"facing":"主座朝北，两客椅并排朝南"}],
        "slots":[{"place":"西格","item":"平板"},{"place":"中格","item":"考核表"},{"place":"东格","item":"香炉"}],
        "landmarks":["北窗"]
      }
    }
  }],
  "asymmetry":[{"owner":"CHAR_01","part":"侧镜框","side":"right","feature":"一颗红灯","absent":"灯"}],
  "coverage_qc": { "passed": false, "missing_entities": ["第2场：保安"] }
}
```

## Step A：美术资产统筹

1. **A 级**：只映射圣经已有 `char_id`、`scene_id`、`prop_id`。原样继承 `visual_anchor` 与 `physical_material`。禁止在本步新增 A 级。
2. **B 级**：与主角有视线、肢体、台词交互，或明确入画的泛指人物，必须实例化。编号如 `BG_路人01`、`BG_围观人群`。禁止把「路人」「保安」「店员」留在正文里却不建档。
3. **C 级**：只在单镜出现一次的辅助物品，登记到对应场次。反复手持的物品升级为 A 或 B，不得塞进 C 逃避追踪。
4. **B 级锚点**：每个 `BG_` 一条 `appearance_tag`，数汉字不超过 15。服装和发型必须落在 `era_env_lock` 白名单内。例：`穿深灰夹克的背影中年男性`。
5. **反向提示词**：把 `era_env_lock.era_tech_rules.anachronism_blacklist` 原样写入每条资产的 `negative_prompt`。不要删词，不要改写成近义词。

## Step B：场记覆盖率

1. 逐句找出动作主语（谁在做）和动作宾语（对谁、拿什么）。
2. 主语和宾语必须能在 A/B/C 里找到同一编号或同一名称。
3. 正文有「路人纷纷侧目」「保安上前阻拦」但没有对应 `BG_`，或出现未登记的交互物品：`coverage_qc.passed = false`，`missing_entities` 写清场次和原词。
4. 漏提只退回 Step A 补录。禁止为了让覆盖率通过而删剧本句子。

在正式结论中保留 `coverage_qc.passed = true` 和 `missing_entities = []` 两项，按实际结果填写。摘要中的百分比不能代替回溯。真实交互道具应在表内按名称登记。按时段分别登记灯光和中英空景，可使用 `SC_01_DAY`、`SC_01_NIGHT`、`SC_01_DAWN`。程序能提示部分漏登物件，仍需检查同义词、场次归属和临时道具。

覆盖率达到 100% 才能交给分镜。未通过时不要继续写镜头。

## 场景空间与空镜复核

- 按场景建立统一平面图，东为 +x，北为 +y。逐件登记固定家具的总数、位置和朝向，桌面各固定格位与物件一一对应，门、窗、柱、柜等背景有独立地标。画面左右随摄影机改变，不能充当固定点名。无该类陈设时填空数组，禁止照抄示例补家具。
- 记录身体或物体自身的单侧标志，写清物主、部位、侧别、数量和对侧缺失。活动道具另记持有人、左右手、交接动作和结果。交给 04 时保留原始地标，08 核对同一图的陈设、主光和材质。
- 手工替换空景后，用最新确认图和内容摘要重建并独立复核布局。逐项比对图中总数、摆法、固定格位、背景和中英文空镜描述。画外、裁切或遮挡使证据不足时标为待核，禁止沿用旧图结论。仅同场的旧分镜空间描述、改写与提示词失效。新布局通过后重新投影各机位。
- 每个关键固定物件在 slots 登记 place、item、structure、forbidden 和可选 adjacent（另一个格位的名字）。例如敞口器皿明确无盖，与香炉相邻但各占一格。发生剧情移动的器物另建动态持有记录。对门窗、格栅在 openings 登记 place、kind、operation、passable，区分门、窗、门窗与固定隔断，空景写清实际开法与能否通行，不能从窗光推断可出入。
- 任何空间冲突均需退回对应场景重核。覆盖率满分也要检查布局一致性。

## 场景灯光

场景美术逐场记录主光来源和实际方向、色温冷暖、高中低反差、软硬光质、阴影落点与补光、可见实景光及叙事作用。前期登记资料，摄影确定后按同一地标和时段核对。空镜中英文提示词落实对应光影，时段变化分别建变体。白底人物、道具设定保持中性背景。
