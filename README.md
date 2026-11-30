# DSH AI Film Studio

统一影视工作台的本地集成代码。DSH 是入口，Film Integration Gateway 管项目和审核，GPU Orchestrator 负责让 Qwen3-VL-4B 与 MiniMax-H3 共用一张显卡。现有 Script AI、ComfyUI 和生产工作流保持原样，通过适配器接入。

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

当前测试覆盖 GPU 互斥、未测量显存拒绝、未知进程不杀、维护模式、报告解析、工作流绑定、审核门禁和 DSH 插件的本地 Gateway 调用。

## 状态边界

这份代码是源码和本地测试通过。它还没有在 Ubuntu 24.04、真实 RTX 5060 Ti、现有 Script AI 或现有 ComfyUI 上运行。
