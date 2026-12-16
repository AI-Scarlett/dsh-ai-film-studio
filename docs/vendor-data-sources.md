# 视频提示词写作依据与证据边界

整理日期：2026-12-16。这里研究的是**怎样写清给模型看的内容**，不需要接入视频生成 API。档案是模型、版本及使用入口的组合，17 份档案不等于 17 家厂商。旧模板仍可用于迁移，不能据此判断对应服务今天可用。

## 如何使用

1. 先选目标模型与生成方式。文生需要交代画面，图生从首图的状态出发；多参考分清素材负责什么，首尾帧写连接两个状态的过程，多镜头才安排切换。
2. 看[同一个镜头的十七种交付正文](vendor-prompt-examples.md)，再查下表对应案例。模型原理、渠道输入方式、创作者经验和本地模板分开看。例如 `[Image 1]` 是特定渠道的引用方式，`@（首帧静帧）` 是工作室手工插图标记，不是所有产品都能解析的指令。
3. 规则收录在[档案写作指导](../dsh-plugin/src/storyboard/data/prompt-guides.json)中。`rules` 为本项目归纳的创作建议，`case_note` 说明示范依据，`sources` 标记官方、渠道或社区，`archived` 标记历史档案。无公开证据时不推算硬上限，不从第三方样例反推厂商保证。

## 案例与可迁移的写法

| 档案 | 来源和案例 | 可借鉴的处理 | 使用边界 |
|---|---|---|---|
| HappyWan | [Replicate 展示案例](https://replicate.com/alibaba/happywan/examples)：防晒棒短片、港口连续镜头 | 先指定每份图片负责人物、商品还是地点；多段动作共享同一环境和物件外观 | 这是公开案例，不是长片一次生成成功率的证据 |
| Wan 2.7 | [阿里云提示指南](https://help.aliyun.com/zh/model-studio/text-to-video-prompt)、[森林探险参考示例](https://help.aliyun.com/zh/model-studio/video-to-video-guide) | 先明确主体和空间，再写运动方向和景别；图生少复述静态设定 | 不将相邻版本、模式的字段或时长混用 |
| MiniMax H3 | [官方多模态生成示例](https://platform.minimax.io/docs/guides/video-generation.md)、[社区 H3-0014](https://github.com/ecomimagelab/awesome-minimax-h3-prompts) | 身份、动作、视线、声音按来源分工；用目光和下颌细节表达开口前的犹豫 | 六段式属于工作室整理方式；官方还展示了普通自然语言，不是只允许六段式 |
| Seedance 2.0 | [BytePlus 指南](https://docs.byteplus.com/en/docs/modelark/seedance-2-0-prompt-guide)、[Vercel 参考素材](https://vercel.com/docs/ai-gateway/modalities/video-generation/reference-to-video)、[imagineVid 创作者案例汇编](https://github.com/imagineVid/Awesome-seedance-2-0-prompts-and-skills) | 将抽象心情换成可见动作；图与视频分别按上传顺序编号 | [Replicate 档案](https://replicate.com/bytedance/seedance-2.0/api/schema)的限制不能当作 Vercel 官方上限 |
| Seedance 2.5 | [Vercel 新片与延长](https://vercel.com/changelog/seedance-2-5-now-available-on-vercel-ai-gateway)、[局部替换](https://vercel.com/docs/ai-gateway/modalities/video-generation/video-editing) | 新拍、续拍和局部替换分别写明确目标，长镜头跟踪位置和接触关系 | 不能从 2.0 推断 2.5 的硬上限；渠道支持的功能不等于插件已全部实现 |
| HappyOyster 1.5 · 实时导演 | [阿里云系列指南](https://help.aliyun.com/zh/model-studio/happyoyster-guide) | 世界观、人物、风格、场景、完整脚本、负面清单 | 仅网页提示词，1.5 接口及真实生成未验证 |
| Kling 4.5 Preview | [官方说明](https://kling.ai/blog/kling45preview-is-now-live-subscribers-get-early-access)、[创作者案例整理](https://www.ai-primer.com/creative/stories/kling-4-5-preview-access-pricing) | 3–45 秒；铺垫、动作、反应和收幅，按接触时刻标拟音 | 仅纳入文生、单图起始，16,000 tokens 不折算为字符；时间码是工作室约定，不套用 3.0 参数 |
| Kling 3.0 | [fal Standard](https://fal.ai/docs/model-api-reference/video-generation-api/kling-video-v3-standard)、[fal 多镜头示例](https://fal.ai/learn/tools/how-to-use-kling-3-0-pro) | 多镜头分配各段时间、方向和落点；元素槽位只引用已绑定素材 | Pro 案例提供写法参考，不替代 Standard 规格 |
| Veo 3.1 | [Google Cloud 最佳实践](https://docs.cloud.google.com/gemini/platform/models/video/best-practice)、[社区双人对话对照](https://github.com/manallen/awesome-ai-video-prompts/blob/main/prompts/scenes/scene-04-two-person-dialogue.json) | 文生跨场重用同一人物与声音特征；发言人、环境声和动作分清 | Google 建议用冒号引出台词以减少文字渲染；若入口不同，以该入口为准。未测 token 时不以字符数冒充 |
| Sora 2 | [OpenAI 状态公告](https://developers.openai.com/api/docs/guides/video-generation)、[摄影简报写法（归档）](https://developers.openai.com/cookbook/examples/sora/sora2_prompting_guide.md) | 场景、摄影、动作和对白分层；例如把微距拍摄与旁白分开 | **仅供历史模板迁移**。官方公布 Sora 2 与 Videos API 于 2026-09-24 停用 |
| Runway Gen-4.5 | [官方 4.5 说明](https://help.runwayml.com/hc/en-us/articles/46974685288467-Creating-with-Gen-4-5)、[图生视频提示指南](https://help.runwayml.com/hc/en-us/articles/48324313115155-Image-to-Video-Prompting-Guide)、[Magnific 渠道](https://docs.magnific.com/api-reference/video/runway-gen-4-5/overview) | 用方向、速度和时机组织人物及环境运动，决定机位是否跟随 | “运动优先”主要针对有首图的情况；文生还需建立画面 |
| Luma Ray 3.2 | [官方首尾帧与多关键帧](https://docs.agents.lumalabs.ai/guides/videos/generation/index.md)、[转场案例](https://lumalabs.ai/news/ai-video-transition-prompts) | 匹配首尾角度、光向和重心，中间描述轨迹；关键转折可另备中间帧 | 时间锚点与普通素材参考是不同概念 |
| Pika 2.2 文生 | [Scenario 各模式说明](https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika) | 从文字建立主体与位置，给出可读的动作终点 | 先试单个变化是创作建议，不是强制次数 |
| Pika 2.2 单图 | [Scenario 单图说明](https://app.scenario.com/api/models/model_pika-2-2-i2v/markdown) | 保住首图主体轮廓，突出可见局部动作 | 一张首图不是素材拼贴 |
| Pika 2.2 Scenes | [Scenario 多素材入口](https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika) | 多素材组合时指定主体、道具和场景的尺度、受光及位置关系 | 素材不是依次出现的时间帧 |
| Pika 2.2 Frames | [Scenario 关键帧过渡](https://docs.scenario.com/get-started/generation/video-generation/video-generation-pika) | 两帧之间只写一段过渡；多帧逐对安排时间和轨迹 | 不当作一般文生多镜头 |
| PixVerse V7 | [官方跟拍和舞蹈节奏示例](https://pixverse.ai/zh/model/pixverse-v7)、[WaveSpeed 文生](https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/text-to-video)、[WaveSpeed 参考生成](https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/reference-to-video) | 依靠方括号时间提示将接触声和动作同步；明确每个已命名参考的用途 | 预览版本的可用时长与功能可能因账户、入口而异 |

[社区跨模型案例集](https://github.com/manallen/awesome-ai-video-prompts)帮助区分“同一场景如何改写”和“不同场景如何设计”。仅借鉴比较方法和写作思路，未搬运长提示词、原片或第三方评分。创作者公开发布不代表独立复测，样本中某类词频繁出现也不代表模型强制要求。

## 本地复核

在项目根目录使用 Node.js 22 或更高版本：

```bash
node scripts/vendor-prompt-benchmark.mjs
node scripts/vendor-prompt-examples.mjs
node scripts/vendor-prompt-examples.mjs --check
node --test dsh-plugin/test/vendor-prompt-matrix.test.js
```

第一个命令对当前每份档案声明的每种模态执行三个原创合成分镜：守塔人举铃、后台放低灯笼、车站转动纸飞机。逐条通过 `compileShotPrompt`、`buildStructuredPromptPack` 和 `renderPromptPackMarkdown`，核对动作、道具、起止位置、对白/环境声、挂图、时间以及复制正文一致性。第二个命令只在代表案例有效时重建文档，第三个检测示例是否过期。测试夹具中的批准状态模拟仅文本参考输入，不含实际资产文件。所有检查均不调用视频服务，不构成成片验收，也不证明稳定出片率。真实验收需记录具体入口、模型版本、原始素材、实际输出、人工判定和失败原因。
