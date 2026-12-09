# DSH AI Film Studio

统一影视工作台的本地集成代码。DSH 是入口，Film Integration Gateway 管项目和审核，GPU Orchestrator 负责让 Qwen3-VL-4B 与 MiniMax-H3 共用一张显卡。现有 Script AI、ComfyUI 和生产工作流保持原样，通过适配器接入。

## 作为 DSH 插件安装

这个仓库现在根目录就有插件 `package.json`，所以可以直接在 DSH 的插件安装里填：

```text
github:AI-Scarlett/dsh-ai-film-studio
```

或：

```text
https://github.com/AI-Scarlett/dsh-ai-film-studio
```

仓库不是 `app-ai-film-studio`，正确名称是 `dsh-ai-film-studio`。

如果安装器支持 pnpm 子目录语法，也可以继续用：

```text
git+https://github.com/AI-Scarlett/dsh-ai-film-studio.git&path:dsh-plugin
```

根目录包只做入口转发，真正的插件源码在 `dsh-plugin/`；修改插件时仍以 `dsh-plugin/` 为准。

DSH 侧边栏里有一个「影视工作室」插件，整条制作流程是可点击的：**创建项目或直接写剧本 → AI 剧本审核 → 审核通过后拆解台词/人物/物品/场景/分镜 → 分镜工坊按拆解结果生成提示词 → 回填镜头并渲染**。页面顶部有制作流程进度条，每一步也能单独进入；未审核的剧本不能拆解，分镜工坊会自动带入已审核剧本和拆解结果。剧本/人物/分镜可以直接在页面里改，也可以把「修改要求」交给 DSH 的 AI 调用工具改。每次写入都有版本号，项目页可以按快照恢复。页面不持有网关令牌，所有操作经 Host 的同源 `/film-studio` 路由转发，令牌只留在 Host 进程里。安装与页面说明见 [dsh-plugin/docs/DETAIL.md](dsh-plugin/docs/DETAIL.md)。

## 本地运行（Windows）

插件默认连本机网关 `http://127.0.0.1:8780`：

```powershell
# 1) 令牌：写入 ~/.dsh/film-studio.token，或设置 FILM_STUDIO_API_TOKEN
# 2) 启动网关（默认内存调度器，项目/剧本/审核/拆解/提示词可用；视频分析和 H3 渲染会排队）
pwsh -File scripts/run-local-gateway.ps1
# 3) 刷新 DSH 页面；侧边栏「影视工作室」→ 项目 → 直接写剧本开始
```

需要真实视频分析和 H3 渲染时，把 `config/film-studio.local.yaml` 的 `orchestrator.mode` 改成 `http` 并指向 GPU 编排器（例如 `http://100.106.208.57:8765`），或把插件行切回 Ubuntu 网关地址。完整远程部署见 [docs/remote-lan.md](docs/remote-lan.md)。

## 安装

先检测，不改系统：

```bash
python3 scripts/film-install.py --config config/film-studio.example.yaml
```

检测报告会列出缺少的程序、服务、模型和工作流，并给出可执行的安装命令。确认后再安装 Film Studio 自己的依赖：

```bash
python3 scripts/film-install.py --config config/film-studio.yaml --apply
```

`--apply` 只会安装缺失的 Ubuntu 包，并创建本项目虚拟环境。它不会下载 Qwen 或 MiniMax-H3 权重，也不会覆盖现有 ComfyUI。模型权重、Script AI 启动命令和 H3 工作流路径需要在 P0 盘点后写入配置。

## 本地验证

```bash
bash scripts/run-tests.sh
```

当前测试覆盖 GPU 互斥、未测量显存拒绝、未知进程不杀、维护模式、报告解析、工作流绑定、审核门禁、令牌校验、网关到编排器的 HTTP 调用、worker 命令占位符，以及 DSH 插件的本地/远程 Gateway 调用。

## 内网部署（模型在另一台 Ubuntu 服务器）

推荐把 Gateway + GPU Orchestrator + 适配器整套放在 Ubuntu GPU 机器上，Windows 上的 DSH 只作为瘦客户端，通过 HTTP + Bearer Token 调用网关；最省事的连法是 SSH 隧道，其次才是 `0.0.0.0` + 防火墙 + TLS。完整步骤、改动清单和安全边界见 **[docs/remote-lan.md](docs/remote-lan.md)**。

配套文件：

- `config/film-studio.lan.example.yaml`：通用内网配置样例
- `config/film-studio.ubuntu.yaml`：Tailscale 实测部署配置（真实路径、绑定、实测显存峰值）
- `deploy/systemd/film-gateway-lan.service`、`film-orchestrator.service`、`film-gateway-tailscale.service`
- `scripts/check-remote.py`：在客户端逐项体检连通性/令牌/编排器
- `scripts/script_ai_worker.py`：包装现有 Script AI（Whisper + Qwen3-VL），不改它的代码
- `scripts/build_h3_workflow.py`：从 ComfyUI `/history` 提取 API 格式 H3 工作流并给出绑定表
- `scripts/import-analysis.py`：把 Ubuntu 上的分析报告回填到项目

## 状态边界

这份代码是源码和本地测试通过，并且已经在真实环境跑通：Ubuntu 22.04 + RTX 5060 Ti 16G + ComfyUI 0.46 + Qwen3-VL-4B，跨 Tailscale 完成 上传 → 分析（4 个分镜）→ 回填 → H3 渲染（4.5s 带音频 mp4）→ 网关代理下载，实测峰值 Qwen 4860 MiB / H3 14041 MiB。部署细节与踩到的坑见 [docs/remote-lan.md](docs/remote-lan.md) 第 10 节。

