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

在插件根目录分别检查故事、剧本和全案。下列入口均支持文件路径或标准输入 `-`，并输出 JSON。`--strict` 下退出码 0 表示通过，1 表示阻断或输入错误，2 表示须复核。未指定 `--strict` 时，带提醒的结果也可能退出 0，自动化应同时检查 `ready`。

~~~sh
node .dsh/skills/story-developer/pre-check.mjs --strict story.json
node .dsh/skills/script-qc/pre-check.mjs --strict script.md
node .dsh/skills/storyboard-and-prompt-engineer/pre-check.bundle.mjs --accept film.md
~~~

跨 Agent 验收固定运行 `node pre-check.bundle.mjs --accept film.md`。必须保留原始 JSON 和退出码。该模式强制执行全案、制作包和渠道检查及严格退出，分列 checks.production、checks.handoff 与 checks.channel。比较结果时先核对 receipt.version、checkerSha256、inputSha256 和命令。只有退出 0 且 ready=true 才代表本地文字检查通过。缺渠道证据、模型创作意见、未实测的口型或媒体状态分别报告。旧参数仅用于定位单项问题。外部结构化输入 `film-delivery/v1` 和多段剪辑、音画映射、状态台账示例见分镜技能。

每份可投喂的最终文件都要单独运行 `--accept` 并保留对应回执。合订稿、单独分镜、不同渠道导出各自验收。页尾 `status=success` 仅描述本地编译，不能替代验收、试读或实投。保留原词、说话人和跨镜承接，改编须另列授权与逐句对照。

按素材坐标记录 `source_takes`，按剪入时长 `edit_sec` 累计成片和附录。镜内发声窗以成片本镜为零点，外部 U 单元的声音设计默认按素材计时。净窗按常速中文每秒 4.2 字、慢速或童声 3 字估算，英文分别为每秒 2.8 和 2.2 词。超出估时要试读，明确窗口超过每秒 8.4 字或 5.6 英文词按工作室规则阻断，混合语言按各自耗时相加。动作配额和多句拆镜属于工作室制作规则。厂商实际限制以具体渠道与模态的档案为准。

全案 Markdown 保留故事圣经、Gate 0、节拍或大纲、场次剧本、剧本质检、资产清单、双语提示和分镜章节。故事原始对象放入 json 围栏。Gate 0 表格分列规则 ID、状态、证据和解释。`--all` 强制检查全案。单独制片表或 JSON 用 `--full`。全案检查也可由 `--full` 识别标题后触发。

`specChecks.assets` 仍统计表内已识别的资产 ID，`baseAssets` 按基础编号去重。`sceneVariants` 统计登记、实际引用、灯光或单元时段中识别出的不同场景与时段组合，同场景的多个名称不重复计数。`referenced` 是投喂正文独立引用数。3 人物、2 道具、2 场景展开为 4 个场景时段，若均使用，分别得到 7 个基础资产、4 个场景变体、9 个引用。辅助物件按名称另核。

单独排查制片字段使用 storyboard-and-prompt-engineer/pre-check.bundle.mjs --full --strict，片段复核可省略 --full。核对 specChecks 中的镜头、资产与光影记录，逐项解释未登记或未用的资产。

- specChecks.units 统计主单元，shotRows 统计独立分镜记录，unitSpecs 统计仅在单元层面核对的摄影记录。readback.phases 只计投喂正文的动作段。一个单元内可以有多段动作，缺少独立镜号行时 shotRows 为 0。旧版 specChecks.shots 已拆分。
- 完整交付按镜号核查 12 项基础摄影与 3 项光影参数。只有单元摄影表时按单元核查。单元资料无法证明每次切镜都已独立填写。缺项按编号列为待复核。

- 分镜与投喂包交付前对最终 Markdown 或 JSON 运行 storyboard-and-prompt-engineer/pre-check.bundle.mjs --accept。只有 ready=true 且与实际镜头、叠字、资产和声音清单一致才标记程序通过。status=review_required 须逐项试读或复核，不得按 ok 单独放行。逐段核对绑定头、内联别名、帧输入与遮罩时间，失败时退回重编译。

- 圣经资产数量、五幕估算时长、场次/景别词、模糊年代、黑名单：`story-developer/pre-check.mjs` 的 `precheckStoryBible`。默认使用 project_setup 的单集时长和集数，显式调用参数优先。时长估算只针对五幕正文，须另做对白试读。
- 对白超过 18 字、书面语、热词、跨时代物品：`script-qc/pre-check.mjs` 的 `precheckScript`。
- 剧本识别 [对白]、[OS/画外音]、[OS]、[旁白] 及角色具名的 Markdown 引号台词。分列对白、画外音、发声合计和全部锁定行。内联 LOCKED 优先，旧版 lockedDialogueLines 按原始行号。零命中退回解析，明确无声剧本设 allowSilent。扁平圣经须标明 core_props，完整道具清单不能充当预算清单。
- 场内世界点位由 `dsh-plugin/src/production/scene-space.mjs` 按机位投影并核对投喂正文。材质、动作、视线与真实遮挡由对应岗位结合剧情和画面复核。

## 熔断

`gate0-reviewer` 最多打回 2 轮。`retry_round >= 2` 仍未通过时废弃创意，不得开第 3 轮。
