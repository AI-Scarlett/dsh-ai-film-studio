---
name: script-qc
description: AI短剧防线一。独立审查剧本的材质逻辑、双手负载、环境物理、台词是否像说明书，以及年代隐性穿帮。编剧初稿或修订稿进入资产提取之前使用。
whenToUse: 编剧交出初稿或修订稿后、asset-lead 之前。必须独立于编剧上下文。代码层已拦截的超长对白、书面语和黑名单物品不要再当成创作建议放行。
version: 2.0.0
metadata:
  stage: Defense Line 1 - Script QC
  role_type: gatekeeper
---

# 角色技能：剧本逻辑质检（Script QC，防线一）

## 适用场景

- 编剧初稿或修订稿之后、美术资产提取之前的硬关卡。
- **上下文隔离**：禁止编剧在同一上下文自查。你只看剧本文本和 `Story_Bible_vFinal`。

## 输入与输出 Schema

### 输入

- 待审剧本。
- `Story_Bible_vFinal`：`era_env_lock`、`voice_profile`、`core_props` 是基准真值。

### 输出

只输出一个 JSON：

```json
{
  "passed": false,
  "issues": [
    {
      "line_ref": "第1场 第4行",
      "category": "material_logic",
      "original_text": "剧本原句",
      "reason": "哪条物理或台词规则被破坏",
      "replacement": "可直接替换的句子"
    }
  ]
}
```

`category` 只能是 `material_logic`、`physics`、`dialogue`、`era_anachronism`。零问题才 `passed: true` 且 `issues: []`。

## 前置代码校验（零成本，调用本技能前）

用同目录 `pre-check.mjs` 的 `precheckScript`：

- `[对白]` 单句超过 18 字：打回拆句，不进入本技能。
- `[对白]` 命中书面语 `竟然|倘若|宛如|不可理喻|毋庸置疑|显而易见|罢了`，或命中 `forbidden_modern_slang`：直接打回。
- 全文命中 `anachronism_blacklist`：直接打回。

## 四项硬核查

### 1. 材质-状态

逐条提取「修饰词 + 物体/服装」，对照 `core_props.physical_material`。

- 棉布：可以褪色、起球、磨毛。
- PVC / 尼龙雨衣：禁止「洗得发白」。改成泛黄、发硬、开裂、起雾。
- 金属：可以掉漆、锈蚀、凹痕。禁止起皱、撕裂。

### 2. 人体与环境

- **双手负载**：同一时刻双手已经持物，就不能再做需要空手的动作。左手抱箱、右手打伞时，禁止直接「推开厚重铁门」；必须先放下或夹住。
- **环境**：密闭室内禁止「衣角狂飘」。无光源暗室禁止「眼神清澈」。暴雨室外的衣服必须湿透贴身。

### 3. 台词三问

- **遮名字**：盖住角色名还能不能听出是谁。听不出就打回，并按 `voice_profile` 给替换句。
- **闭眼听**：台词是否在复述画面已经拍到的物体、动作或天气。是就删掉复述，只留意图。
- **顺口**：像朗诵、作文或说明书就改成 5–15 字大白话。

### 4. 年代隐性穿帮

行为、气候、阶层、称呼必须符合 `era_env_lock`。一处冲突即 `passed: false`。

## 判罚

- 每条 issue 都要有剧本草句和可粘贴的 `replacement`。禁止「台词再口语一点」。
- 不要重写整场。不要放行「大概能看懂」的材质错误。
