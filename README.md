# DSH AI Film Studio

[![GitHub](https://img.shields.io/badge/GitHub-AI--Scarlett%2Fdsh--ai--film--studio-181717?logo=github)](https://github.com/AI-Scarlett/dsh-ai-film-studio) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

**AI 短剧生产工作台**：作为 DSH 侧边栏插件，为从故事构思、剧本创作到分镜提示词提供连贯的可视化制作流程。默认在 DSH Host 内运行项目后端，不要求另起网关服务。

新项目默认 **16:9 · Seedance 2.5 · 参考生视频**。请先准备并绑定参考素材；如要纯文本生成，请明确选择文生视频。人物三视图白底，场景和道具四视图。物品总数与可见数分开核对，剧情增减须登记原因。

### 提示词与原生语音

资产默认中英双语。视频默认中文优先并适配模型，也可选英文或双语；跨语言导出调用模型翻译并复核，保留台词原文。对白、独白与画外音默认原生生成；不支持语音的模型遇到台词会阻断，请更换模型或明确选择后配。提示词包按四章组织，制作附录可折叠。

### 世界观与视觉基准

在项目中填写年代、国家、地域、文化、科技、建筑、交通、道具、服装、光源、影调和禁用项。角色个人设定优先于默认族裔与服饰；不从国籍推断外貌。未指定的内容可留空。故事年代不决定摄影年代，架空题材可自定技术规则。穿帮检查只覆盖已登记的禁用词和部分有明确年份的技术，不替代人工审校。

### 故事资产圣经与时间线

新故事会附带双语资产档案。在独立生产中核对人物身份、声音、服饰、场景尺寸和道具，检查日期、周岁、季节后确认。跨季换装或天气变化写入 changes，不变时说明 season_reason。闪回按实际事件时间读取状态。修改档案后重新生成剧本和分镜；请使用完整 JSON 交接，旧项目不会自动补写档案。缺乏依据的国籍、民族、族裔和种族分别标为待确认，不按外貌猜测。

### 先看故事，再补档案

只有创意时，在独立生产中点「先读完整故事」，读完结局、改好正文，再补人物、场景、道具和时间线。已有原稿时点「已有正文，只补档案」，保留原文。核对并确认档案后再编剧和拆分镜头。长稿中断后可用原任务继续，输入相符的已完成批次会复用。遇到计费状态不明的请求，先核对服务商记录再重试。

### 独立生产

从「独立生产」选择完整故事、文学剧本、拆解、片段规划、资产或提示词。粘贴正文或导入 TXT、Markdown、JSON，无须把外部资料冒充已审批项目。用 JSON 保留镜号、来源、道具状态与模型变体，用 Markdown 复制正文。独立任务不自动写入项目，请在离开前下载结果。切换模型后由原分镜重新计算片段，不覆盖原稿。正式制作包仍需在项目中完成审批。远程 Python Gateway 的项目导出只保存快照；提示词包由工作台的 Host 文本编译器导出。

默认仅产出前置资料。结构化分镜规划可本地计算；故事、剧本、分镜补全、资产、必要的英文翻译及可选润色会调用所选文字模型。翻译和润色需再发一次语义核对请求，可能产生文字模型用量。图片、声音、视频交给外部工具制作。保留已有首尾帧扩展和历史素材查看；只有宿主配置 `enableMediaExtensions: true` 且单独向旧首尾帧接口提交 `confirm_media_generation: true` 时才允许调用该扩展，常规流程不调用。旧版 API 映射不作为文本生产门槛，未经独立证实的映射不标为已验证。

可用 `film_prepare_materials`，参数为 `stage`（`story` / `screenplay` / `breakdown` / `plan` / `assets` / `prompts`）、`input`（正文或上一步 JSON）、`meta`（如 `{"vendors":["seedance25@vercel-gateway"],"modalities":["ref_video"],"aspect_ratio":"16:9"}`），可选 `selection`、`polish`。见[案例依据](docs/vendor-data-sources.md)与[不同模型的原样输出](docs/vendor-prompt-examples.md)。运行 `npm run test:vendors` 做文本回归，不渲染视频。

生产统筹：从独立生产或项目页进入，先核对解析出的原镜号和对白，再对需确认的镜头运行空间会审。默认 Seedance 2.5、参考生视频优先、16:9、原生声音；手动 @ 与网关语法分开。会审不是正式审批，实际调用与返工见项目页岗位记录。

自动草稿（`film_prepare_materials` 的 `stage:auto`）：程序和模型独立读稿、按场景分批、复用未变化的镜头，支持断点恢复与返工前后对照。默认不设累计字符硬上限，显式预算仍生效。仅生成文本，使用模型可能产生费用。

**最新版本：0.18.3** · [GitHub Release 下载页](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/tag/v0.18.3) · [直接下载ZIP](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v0.18.3/dsh-ai-film-studio-0.18.3.zip) · [SHA-256](https://github.com/AI-Scarlett/dsh-ai-film-studio/releases/download/v0.18.3/dsh-ai-film-studio-0.18.3.zip.sha256) · [发布清单](https://raw.githubusercontent.com/AI-Scarlett/dsh-ai-film-studio/v0.18.3/release/0.18.3/manifest.json) · MIT License

**兼容性边界：**已按 DSH 0.3.0-rc.1 的 WebServer owner Peer 和官方 Plugin Manager 契约接入，并保留旧版 DSH 的认证回退；`profiles` 仍只声明 `web`，DSH Desktop 实机验收尚未完成。

**自动更新说明：** 同版直接提示已是最新版本。请优先使用发布页提供的完整提交安装地址，而不是版本标签。0.18.3 通过当前 Profile 的 DSH 官方插件管理器更新，不再查找本机 `dsh` 命令。旧版本按标签安装的用户需要手动迁移一次：在 DSH 插件管理器中将来源固定到 v0.18.3 对应的完整 40 位 commit SHA；之后插件内自动更新会由 DSH 官方管理器处理。

**验收边界：**源码、构建与发布包校验不等于真实 DSH Desktop 运行验收；也未调用真实视频模型验证生成效果。模型资料来源和适用边界见案例依据。


> 仓库名是 `dsh-ai-film-studio`（不是 `app-ai-film-studio`）。本仓库根目录是可安装的 DSH Bundle；插件实现位于 [`dsh-plugin/`](dsh-plugin/)。

## 功能一览

```text
项目/故事 → AI 编剧 → 剧本审核与重写 → 审核门禁 → 剧本拆解
                                                ↓
系统角色契约 / 12 岗位 ← 角色与场景资料 ← 分镜资产和提示词
                                                ↓
                                     镜头提示词 → 回填项目镜头
```

- **项目与剧本版本**：管理项目、故事基线、剧本正文、历史版本与恢复记录。
- **AI 编剧**：从梗概扩写短剧剧本，支持后续按评审意见重写；按步骤选择 DSH 中已配置的模型。
- **剧本医生与审核**：评分、结构检查、问题分级、可替换修改建议；审核通过后才允许进入拆解，可保存为新版本。
- **剧本拆解**：把通过审核的剧本拆为对白、人物、物品、场景和按时间顺序衔接的镜头；检查台词覆盖和场景锚点，并支持长剧本分段处理。
- **事件与状态迁移**：拆解时检查事件遗漏、重复、乱序、未知实体和视觉证据；交付前按主体/动作/目标/接触/接收方/结果复审事件语义，并验证镜头内起止状态变化。
- **双层角色视觉设定**：分别记录 `ethnicity`（生物族裔/族群/物种，外貌 DNA）与 `cultural_style`（地域文化/时代服饰体系）。项目可设默认值，人物可独立覆盖；族裔不自动决定穿着。
- **12 岗位虚拟剧组**：含人物关系、角色造型、道具服装、图像/视频提示词与连续性等职责说明和结构化交付约定。三道防线保持生产与质检分离：02 独立审物理逻辑，09 提取 A/B/C 资产，12 核对覆盖率、跨镜状态和环境锁。
- **Storyboard Studio**：从已拆解实体生成角色、场景、道具资产提示词，按固定镜头清单生成多厂商提示词，支持逐镜重绘、锁定资产和提示词学习。
- **《分镜提示词包》固定交付格式**：每镜分「制作备注（挂图清单/起幅方式/尾帧输出/强物理动作，勿复制给模型）」与「投喂正文（单个 text 代码块，整段复制）」；正文按所选视频厂商的 dialect 输出（timeline 时间轴 / h3 六段式 / reference_list 的 @Image1 / 英文厂商的 prose 等），非编号语法厂商用 `@（人物参考图）`/`@（资产参考图）`/`@（上一镜尾帧）`/`@（首帧静帧）`/`@（尾帧静帧）` 槽位标记，段末固定 `影调风格：……。`。可用 `film_rewrite_storyboard_prompts` 调 LLM 草稿润色（校验不通过不替换）。Markdown 依次为阅读说明 → 目录 → 素材资产（中文/英文/跨镜锚点）→ 视频生成提示词 → 通用负面提示词 → 使用说明；`prompt_pack.format_check` 记录格式硬校验结果。
- **Shot IR 与逐镜交付**：按主体、结构动作、姿态、支撑、接触点、运镜、音频和起落状态生成单镜正文；模式、时长、素材、计量方式和请求参数分别经过统一编译及厂商预检。参考图可在分镜页补充、裁切、预览和人工确认，保存真实 PNG 哈希。
- **生产审批与能力评测**：项目页按岗位审核版本化交付，记录字段返工、逐镜复审、提示词设计评分及人工填写的生成结果。编译、预检和真实生成分别标记。交付素材只使用 Host 配置的匹配远程映射或显式启用的上传回调。
- **全流程生产约束**：剧本/拆解/资产/镜头提示词均有上游预检与生成约束注入，生成后做语义审计；系统页和 Storyboard 页提供人工复核及逐条结论保存。覆盖衣物引用、道具动作、状态变化、天气/环境和镜头锚点。每项问题须有原文证据；模型缺失或失败时标记 `partial`，不会冒充通过。审计仅保存报告和有限证据摘录，不保存完整源文。修复草稿需显式授权，不会自动覆盖剧本。
- **提示词可执行性**：最终模型提示词按八个维度评分，绑定镜头版本、厂商档案和提示词指纹；维护者可用 [Prompt Delivery Benchmark](docs/prompt-delivery-benchmark.md) 对审核过的真实镜头集做版本对比。
- **工具调用**：向 DSH Agent 暴露项目、AI 编剧、审核、拆解、分镜和虚拟剧组等操作。
- **可扩展注册表**：模态、虚拟岗位和 Host 工具使用带重复项校验的注册表；岗位、模态及网关工具定义以数据表维护。剧组可按镜头、场景、节拍或资产 ID 加载局部上下文，范围化运行只生成草稿。
- **参考图检查**：JPEG/WebP 在浏览器解码并转成 PNG，服务端再检查转码图的像素、布局和尺寸后保存。
- **端到端逻辑约束**：生成前预检、生成中注入上游事实与连续性规则、生成后语义审计、手动复核与项目内审计历史；覆盖人物衣着引用、状态变化、道具交互、天气/环境与镜头锚点。每个候选附原文证据，语义审计失败显示 partial，不会假报通过，也不会自动覆盖剧本。

### 角色字段的边界

| 字段 | 用途 | 例子 | 由什么决定 |
|---|---|---|---|
| `ethnicity` | 稳定的生物特征 / 外貌 DNA 标签；07 角色造型环节将其具体化为肤色、骨相、眼型、发色和发质锚点 | `中东 / 阿拉伯裔`、`精灵` | 人物覆盖优先，否则继承项目默认 |
| `cultural_style` | 基础服装所遵循的文化、年代和服饰体系 | `现代都市商务`、`中式古装`、`赛博朋克 / 未来机能风` | 人物覆盖优先，否则继承项目默认；分场造型再由 09 设计 |

用户可以在「人物物品」页编辑项目默认和每个人物的两个字段；拆解、角色资产和提示词环节会继续携带这些锚点。人物值和项目默认值均可留空；不根据现实族裔自动推断服装、宗教、性格或背景。四视图的视觉提示词应把族裔标签落到可复现的可见特征，镜头提示词只带必要的简短身份锚点，避免模型换脸和冗长提示词。

## 数据、隐私与运行边界

- **默认本地模式**：无需单独部署 FastAPI Gateway、网关令牌或 `127.0.0.1:8780`。项目、剧本、版本、拆解数据默认保存在 `$DSH_HOME/film-studio-data`；未设置 `DSH_HOME` 时通常是 `~/.dsh/film-studio-data`（Windows：`%USERPROFILE%\\.dsh\\film-studio-data`）。
- **模型调用**：经 DSH Host 的 LLM 路由执行，插件 UI 不保存供应商 API Key；须先在 DSH 配置至少一个可用模型。
- **审计存储**：`$DSH_HOME/film-studio-audits/audits.json`，每项目保留最近 30 份报告，不保存完整剧本原文；报告证据片段仍可能包含项目文本，应作为私有创作数据保护。
- **默认远程访问关闭**：远程 Gateway 只有在用户明确切到 `mode: remote`、启用 `allowRemoteGateway` 并配置主机允许列表后才可使用。远程模式需自行保护传输并在两端配置同一个令牌。
- **当前范围**：视频解析、ComfyUI、GPU 调度与渲染不属于本插件当前功能；插件可编译首尾帧图像提示词，但不生成图像，首尾帧模式须由用户提供真实图片文件。人审边界见[用户检查与判断指南](dsh-plugin/docs/user-review-judgment-guide.md)。
- 插件是添加式 DSH Bundle，不修改 DSH 核心或官方插件。
- 逻辑审计历史在 `$DSH_HOME/film-studio-audits/audits.json`，每项目最多保留 30 条报告。报告保存阶段、摘要、证据引用、模型可用/失败状态，不复制完整剧本全文；发现项中的证据片段可能包含用户文本，应按项目私有资料处理。

## 安装

### 从 DSH 插件管理器安装（推荐）

1. 确认你已安装支持 DSH Bundle 插件的 DSH 版本，并在 DSH 中配置至少一个可用模型（用于 AI 功能）。
2. 打开 DSH 的插件管理入口，选择从 GitHub 添加/安装插件。
3. 输入：

   ```text
   github:AI-Scarlett/dsh-ai-film-studio
   ```

4. 完成安装后按 DSH 提示重载插件/重启宿主（Host 端代码更新需要宿主重新加载）。
5. 打开侧边栏「AI 影视工作室」，创建项目开始使用。

> 如果你通过某个安装器只接受 GitHub URL，也可使用 <https://github.com/AI-Scarlett/dsh-ai-film-studio>。请从官方 DSH 插件管理器完成实际安装；不要把本仓库目录复制覆盖 DSH 安装文件。

### 从源码开发 / 本地测试

需要 Node.js（支持 ES modules）以及 Python 测试依赖。克隆并运行：

```bash
git clone https://github.com/AI-Scarlett/dsh-ai-film-studio.git
cd dsh-ai-film-studio
npm run build:client
npm test
npm run lint
python3 -m pytest -q
```

Client 文案和传输代码位于 `dsh-plugin/client-src/`，`npm run build:client` 会生成 Host 加载的自包含 `dsh-plugin/src/client.js`；测试前也会自动生成。安装包包含运行源码，不需要安装时构建。开发测试通过不等于在真实 DSH Profile 中安装或 UI 验收通过。

## 可选：旧版远程 Gateway

通常不需要此设置。只有要连接另一台机器上兼容的旧版 Gateway 时，才在插件行配置中显式设置：

```yaml
mode: remote
gatewayBaseUrl: https://<gateway-host>:8780
allowRemoteGateway: true
allowedGatewayHosts:
  - <gateway-host>
requestTimeoutMs: 30000
```

远程模式须自行部署并维护 Gateway、配置安全的 HTTPS 或可信隧道，并将相同令牌分别配置到 DSH 和 Gateway。插件可从 `gatewayToken`、`FILM_STUDIO_API_TOKEN` 或 `~/.dsh/film-studio.token` 读取令牌；本地默认模式不需要令牌。不要把令牌提交进仓库或粘贴到公开 Issue。

## 数据备份与卸载

- 插件升级/卸载前，建议备份 `$DSH_HOME/film-studio-data`、`film-studio-crew` 和 `storyboard-studio` 目录。
- 在 DSH 插件管理器中禁用/卸载插件。卸载插件本身不会自动清除上述用户数据；如要手动删除数据，请先自行确认备份和目标路径。

## 源码布局

- 根目录 `package.json`、`cordis.patch.yml`、`src/`：可安装包元数据及入口转发。
- `dsh-plugin/src/`：DSH Host 服务、嵌入式项目后端、AI 提示词与客户端工作台。
- `dsh-plugin/src/character-profile.mjs`：双层人物视觉设定、项目默认和人物覆盖规则。
- `dsh-plugin/src/crew/`：12 个岗位定义、提示词和版本化交付。
- `dsh-plugin/src/storyboard/`：规则、资产、提示词、存储与连续性逻辑。
- `shared/`、`gateway/`：兼容 Gateway 的数据契约和可选旧版服务实现；默认本地模式不要求部署它们。
- [`docs/production-constraints.md`](docs/production-constraints.md)：全流程约束的设计合同与边界。
- [`docs/release-versioning.md`](docs/release-versioning.md)：包版本与唯一 npm 锁文件的同步规则。
- `dsh-plugin/docs/DETAIL.md`：功能和内部接口细节；`SECURITY.md`：信任边界与安全说明。

## 开发者与许可

```bash
npm test
python3 -m pytest -q
npm pack --dry-run
```

许可：MIT，见 [`LICENSE`](LICENSE)。问题与功能建议请提交到 [GitHub Issues](https://github.com/AI-Scarlett/dsh-ai-film-studio/issues)；报告安全问题时请勿附带令牌、项目私密剧本或完整用户数据。
