# AI 短剧全链路技能索引

六个技能按阶段调用。生产岗不能给自己的产物放行。`budget_lock`、`era_env_lock`、`voice_profile` 在 Gate 0 通过后锁定，下游只读。

| 顺序 | 技能 | 类型 | 进入条件 | 失败去向 |
|---|---|---|---|---|
| 1 | `story-developer` 模式 A | 生产 | 灵感或 Gate 0 打回报告 | 先过 `pre-check.mjs` |
| 2 | `gate0-reviewer` | 守门 | PRE_CHECK 通过；独立上下文 | FAIL 回 1；第 2 轮仍 FAIL 则 ABORTED |
| 3 | `story-developer` 模式 B | 生产 | `Story_Bible_vFinal` 已锁定 | 不得新增 A 级资产或改结局 |
| 4 | `screenwriter` | 生产 | 节拍表与分集大纲已锁定 | 勘误只改被点名的行 |
| 5 | `script-qc` | 守门 | 编剧初稿；独立上下文 | 任一 issue 回 4 |
| 6 | `asset-lead-and-coverage-qc` | 生产 + 守门 | 防线一通过 | 覆盖率不足只补漏提 |
| 7 | `storyboard-and-prompt-engineer` | 生产 + 守门 | 覆盖率 100% | 连贯性失败只改分镜；高危衔接禁止 T2V |

## 代码校验

- 圣经数量、字数、场次/景别词、模糊年代、黑名单：`story-developer/pre-check.mjs` 的 `precheckStoryBible`。
- 对白超过 18 字、书面语、热词、跨时代物品：`script-qc/pre-check.mjs` 的 `precheckScript`。
- 材质常识、伏笔、双手负载、覆盖率和四字段状态继承仍由对应守门技能判定，不把正则命中当成事实结论。

## 熔断

`gate0-reviewer` 最多打回 2 轮。`retry_round >= 2` 仍未通过时废弃创意，不得开第 3 轮。
