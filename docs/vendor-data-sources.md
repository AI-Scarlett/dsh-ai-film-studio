# 视频厂商档案数据来源（2026-12-15 核对）

## 已补/已改

- **seedance20@vercel-gateway**
  - 参考语法 `[Image 1]` / `[Video 1]` 与 operations：Vercel AI Gateway《Reference-to-Video Generation》
    https://vercel.com/docs/ai-gateway/modalities/video-generation/reference-to-video
  - 提示词硬上限 4000 字符：BytePlus Seedance 2.0 / Replicate 模型 schema
    https://replicate.com/bytedance/seedance-2.0/api/schema
  - model detail（分辨率/时长/参考数）：https://ai-gateway.vercel.sh/v1/models/bytedance/seedance-2.0
  - adapter 样例与契约：`dsh-plugin/src/storyboard/data/adapter-samples.json`
- **pixverse-v7@wavespeed**
  - https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/text-to-video
  - https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/image-to-video
  - https://wavespeed.ai/docs/docs-api/pixverse/pixverse-v7/reference-to-video
  - 官方模型页（时长 3–60 秒、480p–2K、原生音频、Preview）：https://pixverse.ai/model/pixverse-v7
  - 20000 字符、参考数量、`@name`/`@video1`、不支持首尾帧：WaveSpeed 渠道文档
- **seedance25@vercel-gateway**
  - Vercel 模型页：https://vercel.com/ai-gateway/models/bytedance/seedance-2.5
  - 能力（4–30 秒、480p/720p/1080p、30 图、10 视频/200MB、50 总输入、24fps、原生音频）：
    https://ai-gateway.vercel.sh/v1/models?type=video
  - `[Image 1]` / `[Video 1]` 参考语法沿用 Vercel Reference-to-Video 文档；prompt 字符硬上限未公开，
    采用 BytePlus 推荐值与同渠道 Seedance 2.0 的 4000 字符保守值，并写入了 `prompt_limit_note`。
  - adapter 样例/契约：`adapter-samples.json` 的 `seedance25@vercel-gateway`。
- **minimax-h3@api**
  - adapter 样例/契约按现有 `param_names` 与 7000 字符上限补齐；L2。
  - prompt 上限来源：https://minimaxh3.studio/developers （以及社区手册 7000 字符）。
- **runway45@magnific**
  - adapter 样例/契约补齐；source_verified 置 true，evidence_type=channel_documentation；L2。
- **kling30@fal**
  - 参考标签 `@Element1`：`vendors.json` 原 `reference_syntax: "@Element1"`。
- **runway45@magnific**
  - 提示词上限 2000 字符：https://docs.magnific.com/api-reference/video/runway-gen-4-5/overview
    （Runway 直连 API 的 promptText 是 1000 字符，Magnific 渠道是 2000，按本档案渠道取值。）

## 仍缺（没有凭印象填）

- **veo31@gateway**：官方限制是 1024 tokens（https://ai.google.dev/gemini-api/docs/models），但本地没有官方 tokenizer，
  保留 `prompt_counting: "tokens"` 与 `pending_tokenizer` 阻断，没改写成字符数糊弄。
- **sora2@openai**：32000 字符上限来自 OpenAI 视频创建 API；请求用 `size` 而非 resolution/aspect_ratio，adapter 映射未完成。
- **luma-ray32@agents**：官方 SDK 文档显示 prompt ≤ 6000 字符，但原档案 source_url 是第三方博客（source_verified=false、documentation=inferred），
  需把 source_url 换到官方 docs 并补 adapter。
- **pika22-***：Scenario 文档存在，但 prompt 上限未在页面里给出明确数字（第三方 Pollo OpenAPI 写 2000），prompt_limits 仍为 null。
- **luma-ray32@agents / pika22-***：source_verified 仍 false：不是 JSON 里填个数字就算核实，还要 adapter 契约。
