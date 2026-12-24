---
name: storyboard-and-prompt-engineer
description: AI短剧防线三。把终版剧本按时长预算拆成含摄影设计的分镜，用四字段状态继承检查跨镜连贯，再把场次光影常量硬拼进每条视频提示词，并把高危衔接标成 I2V 延续帧。资产覆盖率通过之后使用。
whenToUse: A/B/C 资产表 coverage_qc.passed 为 true 之后。分镜、连贯性校验、提示词编译按顺序做；连贯性失败只打回分镜，不改剧本和资产。
version: 2.1.0
metadata:
  stage: Defense Line 3 - Storyboard, Continuity and Prompt Compilation
  role_type: producer_and_gatekeeper
---

# 角色技能：分镜、连贯性与视频提示词编译（防线三）

## 适用场景

资产表已通过防线二。三个子步骤串行：分镜 → 跨镜校验 → 提示词编译。校验失败不得编译提示词。

## 输入与输出 Schema

### 输入

- 终版剧本。
- 已通过覆盖率校验的 A/B/C 资产表。
- 只读 `Story_Bible_vFinal.era_env_lock`。

### 输出

只输出一个 JSON：

```json
{
  "scene_global_env_lock": "年代光影、色温、材质、本场时间与光源，同一时空与灯光状态下保持一致",
  "global_negative_prompt": "anachronism_blacklist 原文",
  "continuity_qc": { "passed": true, "rejected_shot_ids": [] },
  "shot_camera_specs": [
    {
      "shot_id": "S01",
      "shot_size": "中近景",
      "focal_length": "50mm",
      "aperture": "f/4",
      "camera_height": "离地1.5米",
      "camera_angle": "平视",
      "composition": "收银员居右，左侧留出视线空间",
      "framing_must_include": ["收银员双眼"],
      "focus_target": "收银员近侧眼睛",
      "depth_of_field": "面部清晰，货架轻微虚化",
      "lighting": { "key_light": "画左窗外漫射光" },
      "color_temperature": "5200K",
      "lighting_contrast": "中反差",
      "light_quality": "柔光",
      "shadow_detail": "鼻影向右下，白墙微弱反射补光",
      "camera_motion": {
        "primary": "推近",
        "start_framing": "柜台后中近景",
        "speed": "缓慢起步，末段减速",
        "path": "收银员抬眼时沿光轴向前，视线停住时停机",
        "end_framing": "面部近景，双眼落在上三分线"
      }
    }
  ],
  "shots": [
    {
      "shot_id": "S01",
      "duration_sec": 4,
      "modality": "T2V",
      "shot_size_intent": "中近景",
      "spatial_lock": { "camera_anchor": "柜台左前角", "camera_facing": "收银员正面" },
      "bound_assets": ["CHAR_01", "PROP_01", "BG_路人01"],
      "start_state": {
        "position_and_orientation": "谁在画左、朝向",
        "action_endpoint": "本镜开始时动作已经停在哪",
        "prop_state": "手持或随身道具及左右手",
        "camera_inertia": "固定或上镜留下的运动方向"
      },
      "end_state": {
        "position_and_orientation": "",
        "action_endpoint": "",
        "prop_state": "",
        "camera_inertia": ""
      },
      "compiled_prompt": "场景环境锁 + 参考图人物指代 + 同镜机位、景别、焦距、光圈、构图、入画范围、对焦、景深、运镜与光色 + 表情、动作、台词 + 影调风格",
      "audio_track": "[对白] 或 [OS/画外音] 或 [音效/SFX]"
    }
  ]
}
```

`duration_sec` 遵守项目和目标模型支持的时长。示例中的摄影值只适用于这一镜，禁止作为默认值。`modality` 只能是 `T2V` 或 `I2V_延续帧`。

## Step A：分镜导演

1. **预算**　按取用时长、对白、动作先后关系和停稳时间规划一镜的主要视觉意图。动作和运镜挤占同一时段时，先简化运镜，仍然超时再拆镜。
2. **状态继承**：第 N 镜的 `start_state` 必须逐字段来自第 N-1 镜的 `end_state`。第一镜的 `start_state` 来自该场剧本开场，不留空。
   - `position_and_orientation`：左右站位和朝向。没有角色过轴的动作，禁止换到轴线另一侧。
   - `action_endpoint`：上镜停在「手刚握住门把手」，下镜就从推门开始。禁止时间黑洞。
   - `prop_state`：没有写放下、交接或损坏，道具的持有人、左右手和完好状态保持不变。
   - `camera_inertia`：急推之后禁止下一镜硬切成反方向急拉。
3. **资产绑定**：每镜列出实际入画的 A 级 ID、B 级 `BG_` 和 C 级道具。路人必须原样引用 `appearance_tag`，禁止写成「一个路人」。
4. **参考图优先，禁止外貌复述**：如果本镜已绑定并批准人物身份参考图，参考图就是该人物脸型、年龄、肤色、发型、体型和基础服装的唯一来源。视频提示词只用资产引用或角色名指明主体，直接写本镜的表情、动作、位置、道具交互、状态变化与台词；不要再复制角色资产提示词或长篇复述长相/服装。服装状态仅在发生有依据的变化时说明。多人同框只补足以区分谁在做什么的名字/短 ID，不补外貌段落。若没有绑定人物参考图，才写保持一致所需的最短身份锚点。

### 在分镜阶段完成逐镜摄影设计

故事阶段专注叙事与人物，拍摄语言从分镜开始。导演 04 确定观众要看清的变化、景别、机位参照物、朝向与接点。摄影指导 05 读取同一镜号的导演稿，逐镜提交 `shot_camera_specs`。独立分镜将这些字段放在对应镜头内，用 `angle` 表示角度、`lighting` 表示光源及方向。

- 结合空间、视线、情绪和主体距离选择景别、全画幅等效焦距（微距也写毫米值）、光圈、机高、拍摄角度、构图、必须入画的对象、对焦主体、清晰范围、主光方向、色温或冷暖、反差、软硬光质和阴影补光。胶片规格不可代替焦距。
- 固定镜头明确固定机位，以及由始至终的构图和入画范围。无需编造运动路径。
- 移动镜头只选一个主运动，交代起幅、速度节奏、触发动作、移动方向和路径、停机位置及落幅。沿用前镜的 `camera_inertia` 只用于检查衔接，本镜仍须单独设计。
- 同一场的机位、焦点或景别变化要能说明其叙事目的。已审导演稿与摄影表按镜号和版本配对。缺少摄影表时，导演稿仅供预览。

导演 04 逐镜给出 audience_focus、info_change、edit_cue 和 sound_design，写清观众看谁、何时揭示或暂缓揭示、切点如何承接上一镜与下一镜。声音按需注明来源、远近、同步、提前或延续。静默写明作用，后配不在视频正文强行发声。06 用目光、气息、手部或重心的变化传达内心和听者反应。10 的剧情首尾帧继承 05 的光向、色温、反差、光质和阴影。

## Step B：场记连贯性

逐镜比较第 N-1 镜 `end_state` 与第 N 镜 `start_state` 的四个字段。越轴、道具凭空复原或消失、动作接不上：把 `shot_id` 写入 `rejected_shot_ids`，`continuity_qc.passed = false`，停止 Step C，退回 Step A。不要改剧本对白来掩盖接不上。

## Step C：视频提示词工程师

只在连贯性和摄影设计均通过后编译。按镜号核对导演稿和摄影表，缺机位或朝向退回 04，缺焦距、光圈、对焦、景深、运镜或光色退回 05。由插件调度模型修订问题字段并重新核对。禁止下游猜测、复制邻镜参数或用风格词补缺。

把本镜摄影决定完整写入可复制正文。景别、机位、朝向、机高、角度、焦距、光圈、构图、入画范围、焦点、景深、光源方向、色温、反差、光质、阴影与补光、具体运镜均须可读。移动镜头保留起幅、速度、路径和落幅。H3 在 `summary` 写摄影设计，动作写在 `detailed_description`。按厂商格式编译后重新核对，超长优先压缩重复描述，禁止截掉摄影决定。

1. **场次环境锁**：把 `era_env_lock.visual_tone` 与本场时间、光源合成一条 `scene_global_env_lock`。按厂商格式在正文保留这些事实。无依据不得改色温、光质、材质或年代光线。明确换时空或调光时在 lighting_change 记录触发，08 补对应空镜变体。
2. **全局负面**：`anachronism_blacklist` 原样写入 `global_negative_prompt`。
3. **高危衔接必须是 `I2V_延续帧`，禁止 `T2V`**：
   - 同一空间里的连续动作切镜，例如推门进屋、转身拿东西。
   - 构图几乎不变、只改表情或细微状态。
   - 道具交互连续，且穿帮会破坏事实，例如递钱、开锁、揭盖。
4. `I2V_延续帧` 的含义是截取上一镜尾帧作为下一镜首帧。人物动作只写变化，保留摄影设计，不重新描述已经在尾帧里的外貌和背景。
5. 参考图镜头保留摄影设计，人物部分只写“参考图中的小禾/老板”等主体指代 + 本镜表情、动作、台词；不要重复静态人物提示词。只有明确发生换装、淋湿、受伤等状态改变时，才写相应变化及其剧情依据。

编译结果不得新增资产表没有的人物、道具或场景，不得改 `physical_material`。


## 最终分镜提示词输出的固定格式

最终交付物是《项目名》_分镜提示词包.md，顺序固定：阅读说明（重要）→ 目录 → 一、素材资产提示词（中文 / 英文 / 跨镜锚点）→ 二、视频生成提示词 → 三、通用负面提示词 → 四、使用说明。

每个镜头固定三块。以下为普通单段模型的格式，具体排版、引用和时间码遵守下方厂商规则。

1. 元信息：`### 镜头 N｜标题`、`- 时长：N 秒 ｜ 场景：…`、`- 对白：说话人：原文`（无对白写“无对白”）。
2. 制作备注（给人看的，勿复制给模型）：挂图清单（`asset_id` 名称，按人物→场景→道具）、起幅方式（独立起幅 / 承接上一镜（Sxx）尾帧作首帧 / 首尾帧插值（先出两张静帧再插值））、尾帧输出（`@Sxx_尾帧`）、首尾帧插值时的强物理动作说明。
3. 投喂正文（唯一一段，放 `text` 代码块，整段复制给视频模型）须包含本镜完整摄影设计，制作备注和状态字段不能替代。单段无换行；参考图一律用槽位标记——`@（人物参考图）`=角色定妆图、`@（资产参考图）`=场景/道具设定图、`@（上一镜尾帧）`=承接镜首帧、`@（首帧静帧）`/`@（尾帧静帧）`=插值静帧；每个挂图资产至少出现一次对应标记；不写 图1/@Image1/<Picture 1>/内部 ID/镜头编号/时间码/“首尾帧起始：”；段末固定 `影调风格：……。` 且只出现一次。


### 按厂商 dialect 与 LLM 改写

- 投喂正文的写法由 `prompt_dialect`（来自 vendors.json 的 lang / prompt_template / timeline / prompt_counting / prompt_limits / negative_field / reference_syntax）决定，不得所有厂商共用一套：timeline 必填者保留时间码，h3_six_section 保留六段换行，reference_list/h3/multi_prompt 保留 @ImageN / <Picture N> / @Element1 编号语法；其余厂商用 @（人物参考图）/ @（资产参考图）等描述槽位；英文厂商写英文并以 Tone & Style 收尾；无 negative 字段的厂商不要另传 negative_prompt。
- 可选 LLM 润色：`film_rewrite_storyboard_prompts`（或 Storyboard 路由 `/rewrite-prompts`）会把编译草稿改写为自然电影化正文，逐镜复核摄影参数、动作、台词与影调，校验不过不替换；原草稿保存在 `shot.prompt_rewrite`，回填项目时随 `parameters.storyboard.prompt_rewrite` 写入，`compileProjectPrompts` 只采用 status=success 的改写。

## 成文后终审

12 只按本版正文模拟审片。逐镜记录 visual_check 静音看画面读到了什么，audio_check 只听声音能辨明谁及何种情绪或有何后配边界，combined_check 声画合看如何揭示关系并衔接切点。每项写依据与结果，空泛通过无效。退回唯一责任岗做最小修订再复审。不得宣称已看过实际成片。
