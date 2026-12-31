# 返航的信号｜十七份视频模型档案，同一动作的写法

灯塔值班室里，守塔人岑岚用右手把铜铃举到肩侧，铃口朝下，手腕停下后铃舌回落。原生对白版本说「船回来了。」英文版本使用人工预先配对的英文分镜和台词。无原生对白的版本按静音画面编排，声音另制。

以下为**原创合成分镜经插件本地编译、导出后的原样正文**，未调用大模型润色或生成视频。相同模态有时会产生相近文字；不要把这些差异解读成模型优劣。所列秒数为本例选择，不是推荐上限。素材均为测试描述，需自行准备对应图片并在实际平台完成绑定。

| 模型档案 | 本例入口 | 时长 | 对比重点 |
|---|---|---:|---|
| HappyWan | 参考生成 | 10 秒 | 有多份参考时，先逐一指定人物、商品、地点各自取用的特征；不要把定妆照背景带入正片。 |
| 通义万相 Wan 2.7 | 文生视频 | 8 秒 | 文生先交代主体、环境和动作方向，再写景别、光源及运镜；图生以原图为起点，只补动态与镜头需求。 |
| MiniMax H3 | 参考生成 | 8 秒 | 分开说明身份、动作、场景、音色分别取自哪份素材，首尾帧与自由参考用途不得混用。 |
| Seedance 2.0 | 多素材参考 | 8 秒 | 按上传顺序分别给图和视频编号，说明哪一项锁身份、哪一项只参考动作；纯文生不用素材标签。 |
| Kling 3.0 | 多素材参考 | 8 秒 | 只对实际绑定的元素按顺序用 @Element1 等标记；纯文生直接描述人物和物体，不能编造元素。 |
| Veo 3.1 | 文生视频 | 6 秒 | 用英文交代景别、空间、光线和一个看得见的变化；文生时跨镜沿用相同的人物与声音特征。 |
| Sora 2（已停服，仅历史参考） | 文生视频 | 8 秒 | 按摄影简报写英文：先明确取景、光线方向和机位，再分步骤描述单个动作的启动、经过和结束。 |
| Runway Gen-4.5 | 图生视频 | 5 秒 | 图生时用位置或短称指代图中主体，优先写移动方向、速度和停下的时机；不要重画首帧服装和背景。 |
| Luma Ray 3.2 | 首尾帧 | 5 秒 | 首尾帧之间写清主体如何抵达终点，指出移动方向、速度变化和固定的环境参照物；不要重复两份静态设定。 |
| Pika 2.2 | 文生视频 | 5 秒 | 从文字建立主体、尺度、位置与环境，给出最醒目的变化和一个明确的结尾。 |
| Pika 2.2 | 图生视频 | 5 秒 | 第一张图决定主体和构图；描述画面哪个局部先动，哪个部位保持稳定，动作最后停在哪里。 |
| Pika 2.2 | 多素材参考 | 5 秒 | 按上传顺序给素材分工：人物负责身份、物体负责外形、场景负责空间；不要将三份背景拼到一起。 |
| Pika 2.2 | 关键帧过渡 | 5 秒 | 按时间排列关键帧，逐对说明起点、运动轨迹、终点与过渡时长，末帧不再另加一段动作。 |
| PixVerse V7 | 多素材参考 | 10 秒 | 用 [0s-2s] 等方括号时间段把动作、运镜、声音排在同一条时间线上；让声音发生在对应接触点。 |
| Seedance 2.5 | 多素材参考 | 12 秒 | 先分清新拍、延长还是局部替换；参考图锁身份、参考视频锁轨迹时分别说明用途，不要一边要求保留一边要求重拍。 |
| 可灵 Kling 4.5 Preview | 图生视频 | 15 秒 | 按时间段写清铺垫、动作和回应；图生沿用首图的材质、站位和光线，不能虚构 3.0 元素标签。 |
| HappyOyster 1.5 快乐生蚝 · 实时导演（仅提示词） | 多素材参考 | 12 秒 | 先锁定世界背景、角色外观与音色、光色、空间和环境音，再写因果相连的脚本及单独的画面和声音禁忌。 |

## HappyWan · 参考生成

- 厂商档案：`happywan@replicate` ｜ 10 秒 ｜ 16:9 ｜ 原生对白
- 制作备注：`@（人物参考图）` 岑岚；`@（资产参考图）` 铜铃
- 观察点：连续拍摄先交代共同空间，分时段描述视线或手部变化与对应声音；改变视点时才标切镜，最后留清楚的动作落点。
- 公开依据：[HappyWan · 概要、绑定、整体设定、分镜设计](https://help.aliyun.com/zh/model-studio/happywan-video-generation-prompt-guide) · [Replicate · HappyWan 公开生成案例](https://replicate.com/alibaba/happywan/examples)

```text
绑定图 @CHAR_01_岑岚 ｜ @PROP_01_铜铃
灯塔值班室，短发女守塔人@CHAR_01_岑岚 站在窗前，右手握住@PROP_01_铜铃。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。@CHAR_01_岑岚（人物身份）。@PROP_01_铜铃（道具形态）。正面，画面中央；铜铃位于胸前，完整。0-5s 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。5-10s 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。目光越过窗框，眉头逐渐松开。岑岚以正面入镜，嘴唇清晰张合，自然的眨眼与呼吸微动，用轻柔清晰的声音，正常语速，开口说道：“船回来了。”。一声短促的铃响，远处传来潮声。铜铃停在肩侧。单人画面，仅岑岚入镜。无字幕，无画面文字，无水印。影调风格：蓝灰晨雾与暖铜反光。
```

## 通义万相 Wan 2.7 · 文生视频

- 厂商档案：`wan27@aliyun-bailian` ｜ 8 秒 ｜ 16:9 ｜ 原生对白
- 制作备注：纯文本，不挂参考图。
- 观察点：多镜头按叙事顺序划定时间和景别，前后镜明确同一物体的位置；对白、环境声和配乐不要混成一条说话内容。
- 公开依据：[阿里云 · 视频生成 Prompt 指南](https://help.aliyun.com/zh/model-studio/text-to-video-prompt) · [万相 2.7 · 参考生视频](https://help.aliyun.com/zh/model-studio/video-to-video-guide)

```text
灯塔值班室，短发女守塔人岑岚站在窗前，右手握住铜铃。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。正面，画面中央；铜铃位于胸前，完整。0-4s 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。4-8s 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。目光越过窗框，眉头逐渐松开。岑岚以正面入镜，嘴唇清晰张合，自然的眨眼与呼吸微动，用轻柔清晰的声音，正常语速，开口说道：“船回来了。”。一声短促的铃响，远处传来潮声。铜铃停在肩侧。单人画面，仅岑岚入镜。无字幕，无画面文字，无水印。影调风格：蓝灰晨雾与暖铜反光。
```

## MiniMax H3 · 参考生成

- 厂商档案：`minimax-h3@api` ｜ 8 秒 ｜ 16:9 ｜ 原生对白
- 制作备注：`<Picture 1>` 岑岚；`<Picture 2>` 铜铃
- 观察点：本工作室使用六段式整理：摘要交代事件，保持项只锁不变事实，细节写真实运动，环境声与配乐分开；不要把人物名字读成台词。
- 公开依据：[MiniMax H3 · 生成与参考用例](https://platform.minimax.io/docs/guides/video-generation.md) · [ecomimagelab · H3-0014](https://github.com/ecomimagelab/awesome-minimax-h3-prompts)

```text
绑定图 @CHAR_01_岑岚 ｜ @PROP_01_铜铃
subject_definitions: @CHAR_01_岑岚 <Subject 1> 岑岚（人物身份）。@PROP_01_铜铃（道具形态）
summary: 灯塔值班室，短发女守塔人岑岚站在窗前，右手握住铜铃。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。影调风格：蓝灰晨雾与暖铜反光
retention_analysis: 单人画面，仅岑岚入镜。无字幕，无画面文字，无水印
detailed_description: 正面，画面中央；铜铃位于胸前，完整。 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。目光越过窗框，眉头逐渐松开。铜铃停在肩侧
overall_soundscape: 岑岚以正面入镜，嘴唇清晰张合，自然的眨眼与呼吸微动，用轻柔清晰的声音，正常语速，开口说道：“船回来了。”。一声短促的铃响，远处传来潮声
non_diegetic_music: none
```

## Seedance 2.0 · 多素材参考

- 厂商档案：`seedance20@vercel-gateway` ｜ 8 秒 ｜ 16:9 ｜ 原生对白
- 制作备注：`[Image 1]` 岑岚；`[Image 2]` 铜铃
- 观察点：把抽象情绪改写成眼神、呼吸或接触点的变化；用一个主运镜引导观众看关键反应，保持角色与道具位置可追踪。
- 公开依据：[BytePlus · Seedance 2.0 提示指南](https://docs.byteplus.com/en/docs/modelark/seedance-2-0-prompt-guide) · [Vercel · 参考素材指代](https://vercel.com/docs/ai-gateway/modalities/video-generation/reference-to-video) · [imagineVid · 创作者分镜案例](https://github.com/imagineVid/Awesome-seedance-2-0-prompts-and-skills)

```text
绑定图 @CHAR_01_岑岚 ｜ @PROP_01_铜铃
灯塔值班室，短发女守塔人@CHAR_01_岑岚 站在窗前，右手握住@PROP_01_铜铃。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。@CHAR_01_岑岚（人物身份）。@PROP_01_铜铃（道具形态）。正面，画面中央；铜铃位于胸前，完整。0-4s 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。4-8s 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。目光越过窗框，眉头逐渐松开。岑岚以正面入镜，嘴唇清晰张合，自然的眨眼与呼吸微动，用轻柔清晰的声音，正常语速，开口说道：“船回来了。”。一声短促的铃响，远处传来潮声。铜铃停在肩侧。单人画面，仅岑岚入镜。无字幕，无画面文字，无水印。影调风格：蓝灰晨雾与暖铜反光。
```

## Kling 3.0 · 多素材参考

- 厂商档案：`kling30@fal` ｜ 8 秒 ｜ 16:9 ｜ 原生对白
- 制作备注：`@Element1` 岑岚；`@Element2` 铜铃
- 观察点：单镜只写一次连续动作；多镜按段给时长、主体运动、相机方向和落点，下一段从前一段的动作结果接起。
- 公开依据：[fal · Kling 3.0 多镜头及元素案例](https://fal.ai/learn/tools/how-to-use-kling-3-0-pro) · [fal · Kling 3.0 Standard 通道](https://fal.ai/docs/model-api-reference/video-generation-api/kling-video-v3-standard)

```text
绑定图 @CHAR_01_岑岚 ｜ @PROP_01_铜铃
灯塔值班室，短发女守塔人@CHAR_01_岑岚 站在窗前，右手握住@PROP_01_铜铃。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。@CHAR_01_岑岚（人物身份）。@PROP_01_铜铃（道具形态）。正面，画面中央；铜铃位于胸前，完整。0-4s 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。4-8s 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。目光越过窗框，眉头逐渐松开。岑岚以正面入镜，嘴唇清晰张合，自然的眨眼与呼吸微动，用轻柔清晰的声音，正常语速，开口说道：“船回来了。”。一声短促的铃响，远处传来潮声。铜铃停在肩侧。单人画面，仅岑岚入镜。无字幕，无画面文字，无水印。影调风格：蓝灰晨雾与暖铜反光。
```

## Veo 3.1 · 文生视频

- 厂商档案：`veo31@gateway` ｜ 6 秒 ｜ 16:9 ｜ 原生对白
- 制作备注：纯文本，不挂参考图。
- 观察点：独立说明环境声和对白。保留台词原语种，明确说话人与语气；若渠道允许，优先在说话动作后用冒号引出台词，减少画面生成文字。
- 公开依据：[Google Cloud · 视频生成最佳实践](https://docs.cloud.google.com/gemini/platform/models/video/best-practice) · [manallen · 双人对白分模型对照](https://github.com/manallen/awesome-ai-video-prompts/blob/main/prompts/scenes/scene-04-two-person-dialogue.json)

```text
lighthouse watch room: Lan, a short-haired lighthouse keeper, stands at the window holding a brass bell in her right hand. Lens: 50mm; Aperture: f/5.6; Shot size: medium close-up; Height: 1.5m; Angle: eye level; Camera position: left of the window; Facing: Lan; Focus: Lan's eyes; Depth of field: Face and prop sharp, soft background; Composition: Face and working hand both in frame; Light source: Blue dawn light catches the rim; Color temperature: 6200K; Contrast: medium contrast; Light quality: soft light; Shadows: shadow detail preserved; Keep in frame: brass bell; Camera movement: static camera. front view, centered; Lan, holding brass bell; brass bell is at chest height, intact. The wrist is relaxed, Lan The opening faces down as her wrist rises slowly. Lan lifts brass bell with her right hand, from chest height to her shoulder, Lan Her wrist stops beside her shoulder as the clapper swings back to center, fingers maintain a firm grip. Her brow relaxes as she looks out to sea. brass bell settles at her shoulder. Lan (soft clear voice, normal pace) speaks with synchronized lip movement: "The boat is back.". One chime above distant surf. Single subject framing of Lan. no subtitles, no on-screen text, no watermark. Tone & Style: Blue-grey morning mist and warm brass reflections.
```

## Sora 2（已停服，仅历史参考） · 文生视频

- 厂商档案：`sora2@openai` ｜ 8 秒 ｜ 16:9 ｜ 原生对白
- 制作备注：纯文本，不挂参考图。
- 观察点：把对白从场景描述中分离，点明发言人；每次只改变一个主要创作变量，避免镜头与人物动作互相冲突。
- 公开依据：[OpenAI · Sora 视频服务状态与历史示例](https://developers.openai.com/api/docs/guides/video-generation) · [OpenAI · Sora 2 提示手册（归档）](https://developers.openai.com/cookbook/examples/sora/sora2_prompting_guide.md)

```text
lighthouse watch room: Lan, a short-haired lighthouse keeper, stands at the window holding a brass bell in her right hand. Lens: 50mm; Aperture: f/5.6; Shot size: medium close-up; Height: 1.5m; Angle: eye level; Camera position: left of the window; Facing: Lan; Focus: Lan's eyes; Depth of field: Face and prop sharp, soft background; Composition: Face and working hand both in frame; Light source: Blue dawn light catches the rim; Color temperature: 6200K; Contrast: medium contrast; Light quality: soft light; Shadows: shadow detail preserved; Keep in frame: brass bell; Camera movement: static camera. front view, centered; Lan, holding brass bell; brass bell is at chest height, intact. The wrist is relaxed, Lan The opening faces down as her wrist rises slowly. Lan lifts brass bell with her right hand, from chest height to her shoulder, Lan Her wrist stops beside her shoulder as the clapper swings back to center, fingers maintain a firm grip. Her brow relaxes as she looks out to sea. brass bell settles at her shoulder. Lan (soft clear voice, normal pace) speaks with synchronized lip movement: "The boat is back.". One chime above distant surf. Single subject framing of Lan. no subtitles, no on-screen text, no watermark. Tone & Style: Blue-grey morning mist and warm brass reflections.
```

## Runway Gen-4.5 · 图生视频

- 厂商档案：`runway45@magnific` ｜ 5 秒 ｜ 16:9 ｜ 静音画面，后期配音
- 制作备注：首帧：守塔人在窗前，铜铃置于胸前。
- 观察点：文生没有首帧可依赖，需另写主体和场景。把镜头移动和环境动态分清，使用简短肯定句。
- 公开依据：[Runway · Gen-4.5](https://help.runwayml.com/hc/en-us/articles/46974685288467-Creating-with-Gen-4-5) · [Runway · 图生视频写法](https://help.runwayml.com/hc/en-us/articles/48324313115155-Image-to-Video-Prompting-Guide) · [Magnific · Runway Gen-4.5](https://docs.magnific.com/api-reference/video/runway-gen-4-5/overview)

```text
References @FRAME_DEMO_1_A_首帧
@FRAME_DEMO_1_A_首帧 front view, centered; Lan, holding brass bell; brass bell is at chest height, intact. The wrist is relaxed, Lan The opening faces down as her wrist rises slowly. Lan lifts brass bell with her right hand, from chest height to her shoulder, Lan Her wrist stops beside her shoulder as the clapper swings back to center, fingers maintain a firm grip. Lens: 50mm; Aperture: f/5.6; Shot size: medium close-up; Height: 1.5m; Angle: eye level; Camera position: left of the window; Facing: Lan; Focus: Lan's eyes; Depth of field: Face and prop sharp, soft background; Composition: Face and working hand both in frame; Light source: Blue dawn light catches the rim; Color temperature: 6200K; Contrast: medium contrast; Light quality: soft light; Shadows: shadow detail preserved; Keep in frame: brass bell; Camera movement: static camera. Her brow relaxes as she looks out to sea. brass bell settles at her shoulder. lighthouse watch room: Lan, a short-haired lighthouse keeper, stands at the window holding a brass bell in her right hand. Silent. Single subject framing of Lan. no subtitles, no on-screen text, no watermark. Tone & Style: Blue-grey morning mist and warm brass reflections.
```

## Luma Ray 3.2 · 首尾帧

- 厂商档案：`luma-ray32@agents` ｜ 5 秒 ｜ 16:9 ｜ 静音画面，后期配音
- 制作备注：起幅：铃在胸前；落幅：铃在肩侧。按此顺序准备两张静帧。
- 观察点：多关键帧只锚定有意义的转折；保持视角、颜色和位置对应。编辑已有素材时明确保留哪些原片运动。
- 公开依据：[Luma · Ray 3.2 视频与多关键帧](https://docs.agents.lumalabs.ai/guides/videos/generation/index.md) · [Luma · 转场设计](https://lumalabs.ai/news/ai-video-transition-prompts)

```text
References @FRAME_DEMO_1_A_首帧 ｜ @FRAME_DEMO_1_B_尾帧
From @FRAME_DEMO_1_A_首帧 transition naturally to @FRAME_DEMO_1_B_尾帧. front view, centered; Lan, holding brass bell; brass bell is at chest height, intact. The wrist is relaxed, Lan The opening faces down as her wrist rises slowly. Lan lifts brass bell with her right hand, from chest height to her shoulder, Lan Her wrist stops beside her shoulder as the clapper swings back to center, fingers maintain a firm grip. Lens: 50mm; Aperture: f/5.6; Shot size: medium close-up; Height: 1.5m; Angle: eye level; Camera position: left of the window; Facing: Lan; Focus: Lan's eyes; Depth of field: Face and prop sharp, soft background; Composition: Face and working hand both in frame; Light source: Blue dawn light catches the rim; Color temperature: 6200K; Contrast: medium contrast; Light quality: soft light; Shadows: shadow detail preserved; Keep in frame: brass bell; Camera movement: static camera. Her brow relaxes as she looks out to sea. brass bell settles at her shoulder. lighthouse watch room: Lan, a short-haired lighthouse keeper, stands at the window holding a brass bell in her right hand. Silent. Single subject framing of Lan. no subtitles, no on-screen text, no watermark. Tone & Style: Blue-grey morning mist and warm brass reflections.
```

## Pika 2.2 · 文生视频

- 厂商档案：`pika22-t2v@scenario` ｜ 5 秒 ｜ 16:9 ｜ 静音画面，后期配音
- 制作备注：纯文本，不挂参考图。
- 观察点：短片先把动作说清楚，再补镜头和风格；无需首帧或素材引用，不向画面强加配音台词。
- 公开依据：[Scenario · Pika 文生视频](https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika)

```text
灯塔值班室，短发女守塔人岑岚站在窗前，右手握住铜铃。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。正面，画面中央；铜铃位于胸前，完整。 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。目光越过窗框，眉头逐渐松开。铜铃停在肩侧。静音。单人画面，仅岑岚入镜。无字幕，无画面文字，无水印。影调风格：蓝灰晨雾与暖铜反光。
```

## Pika 2.2 · 图生视频

- 厂商档案：`pika22-i2v@scenario` ｜ 5 秒 ｜ 16:9 ｜ 静音画面，后期配音
- 制作备注：首帧：守塔人在窗前，铜铃置于胸前。
- 观察点：少用会重塑原图的外貌和材质词，把速度变化和相机移动写成短句。
- 公开依据：[Scenario · Pika 2.2 单图输入](https://app.scenario.com/api/models/model_pika-2-2-i2v/markdown)

```text
绑定图 @FRAME_DEMO_1_A_首帧
@FRAME_DEMO_1_A_首帧 正面，画面中央；铜铃位于胸前，完整。 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。目光越过窗框，眉头逐渐松开。铜铃停在肩侧。灯塔值班室，短发女守塔人岑岚站在窗前，右手握住铜铃。静音。单人画面，仅岑岚入镜。无字幕，无画面文字，无水印。影调风格：蓝灰晨雾与暖铜反光。
```

## Pika 2.2 · 多素材参考

- 厂商档案：`pika22-scenes@scenario` ｜ 5 秒 ｜ 16:9 ｜ 静音画面，后期配音
- 制作备注：`@（人物参考图）` 岑岚；`@（资产参考图）` 铜铃
- 观察点：说明主体相对位置、尺寸与光照关系，明确谁碰触哪个物件、接触后物件是否换手。
- 公开依据：[Scenario · Pika 多参考素材](https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika)

```text
绑定图 @CHAR_01_岑岚 ｜ @PROP_01_铜铃
灯塔值班室，短发女守塔人@CHAR_01_岑岚 站在窗前，右手握住@PROP_01_铜铃。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。@CHAR_01_岑岚（人物身份）。@PROP_01_铜铃（道具形态）。正面，画面中央；铜铃位于胸前，完整。 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。目光越过窗框，眉头逐渐松开。静音。铜铃停在肩侧。单人画面，仅岑岚入镜。无字幕，无画面文字，无水印。影调风格：蓝灰晨雾与暖铜反光。
```

## Pika 2.2 · 关键帧过渡

- 厂商档案：`pika22-frames@scenario` ｜ 5 秒 ｜ 16:9 ｜ 静音画面，后期配音
- 制作备注：`@（人物参考图）` 铜铃 · 胸前；`@（人物参考图）` 铜铃 · 肩侧
- 观察点：核对相邻关键帧的主体位置、视线与光向，用连续变化连接，不要把素材列表误当作硬切镜头。
- 公开依据：[Scenario · Pika 关键帧转场](https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika)

```text
绑定图 @CHAR_opening_铜铃_胸前 ｜ @CHAR_closing_铜铃_肩侧
@CHAR_opening_铜铃_胸前，@CHAR_closing_铜铃_肩侧。灯塔值班室，短发女守塔人岑岚站在窗前，右手握住铜铃。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。Element 1 铜铃 · 胸前（前后镜衔接）。Element 2 铜铃 · 肩侧（前后镜衔接）。正面，画面中央；铜铃位于胸前，完整。 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。目光越过窗框，眉头逐渐松开。静音。铜铃停在肩侧。单人画面，仅岑岚入镜。无字幕，无画面文字，无水印。影调风格：蓝灰晨雾与暖铜反光。
```

## PixVerse V7 · 多素材参考

- 厂商档案：`pixverse-v7@wavespeed` ｜ 10 秒 ｜ 16:9 ｜ 原生对白
- 制作备注：`@image1` 岑岚；`@image2` 铜铃
- 观察点：只有实际命名的参考素材才用 @名称 加空格指代。长片在每次动作转折处重申关键物件归属，不必为用满时长加戏。
- 公开依据：[PixVerse · V7 时间与声音案例](https://pixverse.ai/zh/model/pixverse-v7) · [WaveSpeed · V7 引用素材](https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/reference-to-video) · [WaveSpeed · V7 文生视频](https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/text-to-video)

```text
绑定图 @CHAR_01_岑岚 ｜ @PROP_01_铜铃
灯塔值班室，短发女守塔人@CHAR_01_岑岚 站在窗前，右手握住@PROP_01_铜铃。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。@CHAR_01_岑岚（人物身份）。@PROP_01_铜铃（道具形态）。正面，画面中央；铜铃位于胸前，完整。[0s-5s] 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。[5s-10s] 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。目光越过窗框，眉头逐渐松开。岑岚以正面入镜，嘴唇清晰张合，自然的眨眼与呼吸微动，用轻柔清晰的声音，正常语速，开口说道：“船回来了。”。一声短促的铃响，远处传来潮声。铜铃停在肩侧。单人画面，仅岑岚入镜。无字幕，无画面文字，无水印。影调风格：蓝灰晨雾与暖铜反光。
```

## Seedance 2.5 · 多素材参考

- 厂商档案：`seedance25@vercel-gateway` ｜ 12 秒 ｜ 16:9 ｜ 原生对白
- 制作备注：`[Image 1]` 岑岚；`[Image 2]` 铜铃
- 观察点：长镜头沿动作因果排列数个阶段，交代方向、前后景与关键物件的位置变化；声音跟随事件落点，最后保留可衔接的姿态。
- 公开依据：[Vercel · Seedance 2.5 生成与延长](https://vercel.com/changelog/seedance-2-5-now-available-on-vercel-ai-gateway) · [Vercel · 视频编辑](https://vercel.com/docs/ai-gateway/modalities/video-generation/video-editing) · [Vercel · 多参考素材的编号](https://vercel.com/docs/ai-gateway/modalities/video-generation/reference-to-video)

```text
绑定图 @CHAR_01_岑岚 ｜ @PROP_01_铜铃
灯塔值班室，短发女守塔人@CHAR_01_岑岚 站在窗前，右手握住@PROP_01_铜铃。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。@CHAR_01_岑岚（人物身份）。@PROP_01_铜铃（道具形态）。正面，画面中央；铜铃位于胸前，完整。0-6s 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。6-12s 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。目光越过窗框，眉头逐渐松开。岑岚以正面入镜，嘴唇清晰张合，自然的眨眼与呼吸微动，用轻柔清晰的声音，正常语速，开口说道：“船回来了。”。一声短促的铃响，远处传来潮声。铜铃停在肩侧。单人画面，仅岑岚入镜。无字幕，无画面文字，无水印。影调风格：蓝灰晨雾与暖铜反光。
```

## 可灵 Kling 4.5 Preview · 图生视频

- 厂商档案：`kling45-preview@kling` ｜ 15 秒 ｜ 16:9 ｜ 原生对白
- 制作备注：首帧：守塔人在窗前，铜铃置于胸前。
- 观察点：写明何时跟随、何时停下、谁开口谁倾听；给结尾留出反应时间，接触音和动作同拍。
- 公开依据：[Kling 4.5 Preview 发布与案例](https://kling.ai/blog/kling45preview-is-now-live-subscribers-get-early-access) · [AI Primer · 创作者时间线与收幅案例](https://www.ai-primer.com/creative/stories/kling-4-5-preview-access-pricing)

```text
绑定图 @FRAME_DEMO_1_A_首帧
@FRAME_DEMO_1_A_首帧 灯塔值班室，短发女守塔人岑岚站在窗前，右手握住铜铃。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。正面，画面中央；铜铃位于胸前，完整。0-7s 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。7-15s 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。目光越过窗框，眉头逐渐松开。岑岚以正面入镜，嘴唇清晰张合，自然的眨眼与呼吸微动，用轻柔清晰的声音，正常语速，开口说道：“船回来了。”。一声短促的铃响，远处传来潮声。铜铃停在肩侧。单人画面，仅岑岚入镜。无字幕，无画面文字，无水印。影调风格：蓝灰晨雾与暖铜反光。
```

## HappyOyster 1.5 快乐生蚝 · 实时导演（仅提示词） · 多素材参考

- 厂商档案：`happyoyster15@web` ｜ 12 秒 ｜ 16:9 ｜ 原生对白
- 制作备注：`@（人物参考图）` 岑岚；`@（资产参考图）` 铜铃
- 观察点：长段按起、推、转、延、收安排。实时控制一次只改变一个动作、机位或环境变量；不要为凑段落增加人物道具。
- 公开依据：[阿里云 · HappyOyster 实时导演指南](https://help.aliyun.com/zh/model-studio/happyoyster-guide) · [HappyOyster 网页入口](https://www.happyoyster.cn/)

```text
绑定图 @CHAR_01_岑岚 ｜ @PROP_01_铜铃
【世界观】灯塔值班室，短发女守塔人@CHAR_01_岑岚 站在窗前，右手握住@PROP_01_铜铃。【人物】岑岚按人物参考保持身份外观。【风格】蓝灰晨雾与暖铜反光。【场景】正面构图，面部与持物的手都在画内；窗外的蓝色晨光照亮铃口。【完整脚本】灯塔值班室，短发女守塔人岑岚站在窗前，右手握住铜铃。镜头焦距：50mm；光圈：f/5.6；景别：中近景；机高：1.5m；角度：平视；机位：窗框左侧；朝向：岑岚；对焦：岑岚的眼睛；景深：面部与道具清晰，背景稍虚；构图：正面构图，面部与持物的手都在画内；光源：窗外的蓝色晨光照亮铃口；色温：6200K；反差：中反差；光质：柔光；阴影与辅光：暗侧保留细节；入画：铜铃；运镜：固定机位。@CHAR_01_岑岚（人物身份）。@PROP_01_铜铃（道具形态）。正面，画面中央；铜铃位于胸前，完整。 手腕放松，岑岚手腕缓缓抬高，铃口始终朝下。 岑岚用右手举起铜铃，动作从胸前延伸到肩侧，岑岚在肩侧停住，铃舌轻晃后落回中央，手指牢牢握住。目光越过窗框，眉头逐渐松开。岑岚以正面入镜，嘴唇清晰张合，自然的眨眼与呼吸微动，用轻柔清晰的声音，正常语速，开口说道：“船回来了。”。一声短促的铃响，远处传来潮声。铜铃停在肩侧。单人画面，仅岑岚入镜。无字幕，无画面文字，无水印。【负面清单】不加画外解说，不让配乐盖过现场声。
```
