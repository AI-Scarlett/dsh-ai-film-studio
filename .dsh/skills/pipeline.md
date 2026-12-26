# AI 短剧全链路技能索引

六个技能按阶段调用。生产岗不能给自己的产物放行。`budget_lock`、`era_env_lock`、`voice_profile` 在 Gate 0 通过后锁定，下游只读。

| 顺序 | 技能 | 类型 | 进入条件 | 失败去向 |
|---|---|---|---|---|
| 1 | `story-developer` 模式 A | 生产 | 灵感或 Gate 0 打回报告 | 先过 `pre-check.mjs` |
| 2 | `gate0-reviewer` | 守门 | PRE_CHECK 通过；独立上下文 | FAIL 回 1；第 2 轮仍 FAIL 则 ABORTED |
| 3 | `story-developer` 模式 B | 生产 | `Story_Bible_vFinal` 已锁定 | 不得新增 A 级资产或改结局 |
| 4 | `screenwriter` | 生产 | 节拍表与分集大纲已锁定 | 勘误只改被点名的行 |
| 5 | `script-qc` | 守门 | 编剧初稿；独立上下文 | 任一 issue 回 4 |
| 6 | `asset-lead-and-coverage-qc` | 生产 + 守门 | 防线一通过 | 补录遗漏并核对最新空景和陈设 |
| 7 | `storyboard-and-prompt-engineer` | 生产 + 守门 | 覆盖率 100% 且布局通过 | 按世界点位与各机位投影核对，失败退回相应岗位 |

## 代码校验

完整制片文件使用 storyboard-and-prompt-engineer/pre-check.bundle.mjs --full --strict，片段复核可省略 --full。核对 specChecks 中的镜头、资产与光影记录，逐项解释未登记或未用的资产。

- specChecks.units 统计主单元，shotRows 统计独立分镜记录，unitSpecs 统计仅在单元层面核对的摄影记录。readback.phases 只计投喂正文的动作段。一个单元内可以有多段动作，缺少独立镜号行时 shotRows 为 0。旧版 specChecks.shots 已拆分。
- 完整交付按镜号核查 12 项基础摄影与 3 项光影参数。只有单元摄影表时按单元核查。单元资料无法证明每次切镜都已独立填写。缺项按编号列为待复核。

- 分镜与投喂包交付前对最终 Markdown 或 JSON 运行 storyboard-and-prompt-engineer/pre-check.mjs --strict。只有 ready=true 且与实际镜头、叠字、资产和声音清单一致才标记程序通过。status=review_required 须逐项试读或复核，不得按 ok 单独放行。逐段核对绑定头、内联别名、帧输入与遮罩时间，失败时退回重编译。

- 圣经资产数量、五幕估算时长、场次/景别词、模糊年代、黑名单：`story-developer/pre-check.mjs` 的 `precheckStoryBible`。默认使用 project_setup 的单集时长和集数，显式调用参数优先。时长估算只针对五幕正文，须另做对白试读。
- 对白超过 18 字、书面语、热词、跨时代物品：`script-qc/pre-check.mjs` 的 `precheckScript`。
- 剧本识别 [对白]、[OS/画外音]、[OS]、[旁白] 及角色具名的 Markdown 引号台词。分列对白、画外音、发声合计和全部锁定行。内联 LOCKED 优先，旧版 lockedDialogueLines 按原始行号。零命中退回解析，明确无声剧本设 allowSilent。扁平圣经须标明 core_props，完整道具清单不能充当预算清单。
- 场内世界点位由 `dsh-plugin/src/production/scene-space.mjs` 按机位投影并核对投喂正文。材质、动作、视线与真实遮挡由对应岗位结合剧情和画面复核。

## 熔断

`gate0-reviewer` 最多打回 2 轮。`retry_round >= 2` 仍未通过时废弃创意，不得开第 3 轮。
