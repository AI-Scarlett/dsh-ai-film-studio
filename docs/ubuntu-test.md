# Ubuntu 测试顺序

本机只交付代码。不要在没有 P0 盘点结果时填写显存峰值或 Script AI 启动命令。

跨机器（DSH 在 Windows、模型在这台 Ubuntu）的完整部署见 [remote-lan.md](remote-lan.md)；下面是最短路径。

1. 复制整个 `dsh-ai-film-studio` 目录到 Ubuntu，建议放到 `/opt/film-studio`。
2. 运行 `python3 scripts/inventory.py --output /tmp/film-inventory.json`。
3. 手工确认 Script AI 的真实 Python、启动命令、模型精度、ComfyUI 地址，以及 FL2VA / Ref2VA 工作流备份路径。
4. 把确认后的值写入 `config/film-studio.yaml`。`estimated_peak_mb` 仍保持 `null`，直到单独跑完基准测试。
5. 用 systemd 单元启动 Gateway 和 GPU Orchestrator。二者只监听 `127.0.0.1`。
6. 先测调度互斥，再把现有 Script AI 和 ComfyUI 接进来。不要让 IV Studio 自动安装或更新生产 ComfyUI 节点。
