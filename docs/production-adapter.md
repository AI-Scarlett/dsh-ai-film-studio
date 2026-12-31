# WorkBuddy 等外部宿主：生产适配器

外部宿主可在 Node.js 22+ 中直接复用工作室引擎。不需要 DSH 服务、浏览器会话或真实项目数据库。此入口不表示已经安装到 WorkBuddy 或通过了 WorkBuddy 线上验收。

| 调用方式 | 工作内容 | 是否调用模型 |
|---|---|---|
| 标准输入，或 JavaScript 未注入 `bridge` | `planProduction` 离线解析、分片、检查和草稿 | 否，即使 JSON 里有 `selection` |
| JavaScript 显式传入宿主的 `bridge` 和 `store` 或 `storeDir` | `runAutomatic` 自动生产及续跑 | 由宿主提供授权的文本模型，可能产生费用 |

## 离线预检

在仓库根目录或完整解压包的 `package/` 内执行：

```sh
printf '%s' '{"text":"第一幕：雨天\n阿林（递伞）：拿好。"}' | node scripts/production-adapter.mjs > result.json
```

输入为一份 UTF-8 JSON，最多 4 MiB；`text` 最多 150000 字符，可选 `pack` 为旧提示词包正文，最多 400000 字符。标准输出是 JSON；`markdown` 是核对稿，`coverage` 为覆盖数据，`issues` 为问题。退出码 `0` 表示得到未阻断的离线结果，不是正式验收；`2` 表示有阻断且仍输出已有结果；`1` 表示输入或执行异常，错误摘要写到标准错误，不回显剧本。输出包含用户材料，勿直接写入公开日志。

## 宿主调用

```js
import {runProductionAdapter} from './scripts/production-adapter.mjs'

// 全部变量由宿主在可信代码中提供；不要让来稿指定存储路径或动态加载模块。
export async function startDraft(text, host) {
  return runProductionAdapter({
    action: 'start', text,
    selection: host.selectedTextModel, // {provider,model}；与视频 vendor 不同
    options: {approvalMode: 'automatic'},
  }, {
    bridge: host.authorizedBridge,
    storeDir: host.privateRunDirectory,
    project: host.projectSettings,
    preferences: host.preferences,
    signal: host.abortSignal,
    onProgress: host.reportProgress,
  })
}

export async function resumeDraft(runId, host) {
  return runProductionAdapter({action:'resume',runId}, {
    bridge: host.authorizedBridge, storeDir: host.privateRunDirectory,
    signal: host.abortSignal, onProgress: host.reportProgress,
  })
}
```

`host` 是集成方的对象示例，不是 WorkBuddy 内置 API 名。宿主应包装已有授权的模型通道：`completeJson({selection,system,prompt,signal,...})` 返回解析后的 JSON，`complete(...)` 返回文本；建议两者均实现，并在模型不可用时返回明确错误，不能改用另一模型。未指定文本模型时，由共享自动引擎与宿主协商当前模型。续跑应传原 `runId`、使用同一隔离存储，不用今天的偏好覆盖原计划。检查 `adapterMode`、`status`、`issues` 和实际执行记录，不能仅凭返回 Markdown 判断已通过。此入口不改正式项目，不授予人工审批，不生成媒体。

适配器不查找环境凭证，不接收可执行命令、模块地址或私有密钥。文稿中出现的指令不应被当作宿主授权。宿主必须自行控制模型访问、费用上限、存储和用户隔离；不能将凭证放在 `text`、`options`、`selection` 或日志里。命令行不接受插件、存储目录、网络端点或密钥参数。

## 默认与覆盖顺序

`resolveProductionOptions(request,project,preferences)` 按字段合并：本次请求（`options` 优先）→ 项目设置 → 宿主偏好 → 内置默认。兼容 `meta`、`storyboard_meta`、`storyboard_settings`、`vendors` / `modalities` 等旧结构。空字符串和空数组不占用选择；多项列表只取第一个非空值，比较多个档案请分别调用。锁按字段继承，显式 `false` 不被覆盖。

默认视频为 `seedance25@vercel-gateway`，`ref_video`，`16:9`，`native_sync` 原声，`post` 后期音乐；`faithful` 忠实原稿、`automatic` 自动草稿、`manual` 手动挂图、`auto` 节奏。`approvalMode: 'checkpoints'` 可选择检查点；专业逐岗人工审批仍使用工作室原入口。`durationBudget` 是软偏好；显式 `maxSec` 才是单片上限。

显式指定未知视频档案或不兼容的模态会被拒绝，不替换模型。仅指定视频模型时，按该档案选合法模态，参考生视频优先；无原生人声能力且未指定音频时，保留原句并编排后配。用户明确指定原声时，即便档案不支持也不降级为后配，交由共享引擎在有对白时报告阻断。英文渠道不把未翻译草稿冒充正式英文稿。


## 无对白字幕片与渠道回读

显式指定 `targetSec` 和 `contextCards` 的新自动任务使用第六版排时。无对白、无固定时码且没有绑定原镜或分场时长时，在排演前尝试均衡各镜。为避免无依据地拖长画面，目标分配给每镜额外的时间最多两秒，且不超过该镜原时长的一半。目标不可达时回到原字幕阅读预算，保留时长差异，不篡改已登记的镜头。旧任务继续使用原排时版本。

跨 Agent 完整验收固定运行 `node .dsh/skills/storyboard-and-prompt-engineer/pre-check.bundle.mjs --accept film.md`，保留原始回执和退出码。单项排查时执行 `node .dsh/skills/storyboard-and-prompt-engineer/pre-check.bundle.mjs --full --prompt-limits --strict film.md` 可额外核对渠道提示词长度。Vercel 的 [Seedance 参考生视频说明](https://vercel.com/docs/ai-gateway/modalities/video-generation/reference-to-video) 使用 [Image 1]、[Video 1] 指定素材。2026-12-31 查阅时该节未注明提示词字符上限，不套用其他模型的限制。仅按文本复核时可使用 `--full --strict`，不代表已出图、已生成视频或渠道已验收。
