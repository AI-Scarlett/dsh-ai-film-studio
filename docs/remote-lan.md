# 内网远程部署：DSH（Windows）调用 Ubuntu 上的模型服务

本文回答一个具体问题：**模型程序（Qwen3-VL-4B、MiniMax-H3/ComfyUI、Script AI）全部在另一台 Ubuntu 服务器上，现在这台机器上的 DSH 影视工作台要怎么调用它们，代码要怎么改。**

文档基于仓库 `AI-Scarlett/dsh-ai-film-studio` 的实际代码，不是设计稿。改动已经落在代码里，清单见第 2 节。

---

## 0. 一句话结论

**不要把模型端口暴露给 Windows，也不要在 Windows 上再跑一套网关。**
把 Film Studio 整套（Gateway + GPU Orchestrator + 适配器）继续放在 Ubuntu 那台机器上，它本来就是为“模型在哪台机器，编排就在哪台机器”设计的（需要 `nvidia-smi`、需要能启动/结束模型进程、需要读本机 workflow 文件）。Windows 上的 DSH 只保留 **dsh-plugin** 这个瘦客户端，通过 **HTTP + Bearer Token** 调 Ubuntu 的 8780 网关。

最省事、也最安全的连法是 **SSH 隧道**：Ubuntu 上的网关继续只监听 `127.0.0.1`，Windows 上执行

```powershell
ssh -N -L 8780:127.0.0.1:8780 filmstudio@192.168.1.50
```

然后把插件地址保持 `http://127.0.0.1:8780`，一个防火墙端口都不用开，也不用配证书。只有当你需要多台客户端直连时，才用第 3.5 节的 `0.0.0.0` + 防火墙 + TLS 方案。

---

## 代码里到底调用了哪些模型

| 模型/程序 | 调用方式 | 位置 |
|-----------|---------|------|
| Qwen3-VL-4B（Script AI） | **子进程**启动现有程序，输出 Markdown 报告 | `paths.script_ai_command` → `SubprocessExecutor` → `ScriptAIAdapter` |
| MiniMax-H3（FL2VA / Ref2VA） | **HTTP** 提交 ComfyUI workflow，轮询 `/history` | `comfyui.base_url`（`127.0.0.1:8188`）→ `ComfyUIExecutor` |
| FFmpeg | 本机 CPU 子进程 | `cpu-worker` |

**没有** OpenAI / Ollama / vLLM 之类的 LLM HTTP 客户端。`shared/film_studio/config.py` 里的 `creative_model`（provider/base_url/api_key_env/local_fallback）是占位配置，**没有任何代码读取它**——如果“大模型”指的是给 DSH 聊天用的那个模型，那属于 DSH 自己的 provider 配置，不在这个仓库里。

所以“跨机器调用”只有一条主链路：**DSH → 网关（8780）→ 编排器（8765）→ 模型程序**。网关和编排器之间原本是断的（见第 2 节第 1 条）。

---

## 1. 目标拓扑

```
┌──────────────────────────── Windows（现在这台） ────────────────────────────┐
│  DSH  ──►  dsh-plugin (Node)  ──HTTP+Bearer──►  127.0.0.1:8780 (SSH 隧道)     │
└───────────────────────────────────┬──────────────────────────────────────────┘
                                    │  内网 22 端口 / 或 8780 + TLS
┌───────────────────────────────────▼──────────── Ubuntu GPU 服务器 ───────────┐
│  film-gateway  127.0.0.1:8780   项目/审核/素材/任务入口                       │
│      │ HTTP + FILM_STUDIO_ORCHESTRATOR_TOKEN                                 │
│  film-gpu-orchestrator 127.0.0.1:8765   单卡互斥、显存门禁、tick 循环         │
│      ├─ qwen3_vl  → 子进程：Script AI（Qwen3-VL-4B），退出即释放显存          │
│      └─ comfyui   → HTTP：127.0.0.1:8188（ComfyUI + MiniMax-H3 工作流）      │
│  数据：/data/film-studio/{projects,analysis,renders,ingest}                  │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. 代码里原本的断点，以及这次改了什么

仓库是“源码 + 本地测试通过”的骨架（README 自己也这么写）。真正跨机器调用模型，原来有 5 个硬断点：

| # | 断点 | 原来的行为 | 现在的改法 |
|---|------|-----------|-----------|
| 1 | 网关的 GPU 客户端是内存 stub | `LocalOrchestratorClient` 只把任务塞进 dict，**永远不会真的调度**，`/api/gpu/status` 返回 `gateway_local_stub` | 新增 `gateway/gateway/orchestrator_client.py`：`HttpOrchestratorClient` 走真实 HTTP，`orchestrator.mode: http` 时启用 |
| 2 | 编排器没有 tick 循环 | 只有 `POST /api/gpu/tick` 手动推进，没人调用 → 任务永远排队 | `gpu_orchestrator/main.py` 增加后台 ticker（默认 2s，`FILM_STUDIO_DISABLE_TICKER=1` 可关） |
| 3 | worker 命令拿不到视频路径 | `SubprocessExecutor` 原样执行 `script_ai_command`，`--video/--output` 根本没传 | 支持 `{video} {output_dir} {project_id} {task_id} {shot_id} {prompt} {seed}` 占位符，并自动创建输出目录 |
| 4 | 渲染任务没有执行器 | `engine=comfyui` 走到 `SubprocessExecutor`，命令为空 → `worker_unconfigured` | 新增 `gpu_orchestrator/comfy_executor.py`：提交 workflow、轮询 history、回传 `output_files`，释放时可选 `/free` |
| 5 | 插件硬拒绝非 localhost | `buildUrl` 对任何非 127.0.0.1 地址抛 `GATEWAY_NOT_LOCAL` | 新增 `allowRemoteGateway` + `allowedGatewayHosts` 白名单，默认仍只允许 localhost |

顺带修的配套问题：

- **令牌只认环境变量，不认 `_FILE`**：`systemd` 单元里写的 `FILM_STUDIO_API_TOKEN_FILE` 原来完全没生效。新增 `shared/film_studio/auth.py`，统一支持 `VAR` 与 `VAR_FILE`，常量时间比较，缺令牌直接 503 失败关闭。
- **编排器零鉴权**：现在同样走 Bearer（`FILM_STUDIO_ORCHESTRATOR_TOKEN`），`/health` 例外。
- **ComfyUI 客户端不可配超时/令牌**：`ComfyUIClient.from_config()` 读 `comfyui.timeout_seconds`、`api_token_env`（给反代用）。
- **没有跨机器传视频的入口**：新增 `POST /api/projects/{id}/assets/upload`，流式落盘到 `paths.ingest_root`，避免把整个视频读进内存。
- **没有跨机器自检工具**：新增 `scripts/check-remote.py`（顺着插件的调用路径逐项体检）和 `scripts/import-analysis.py`（把 Ubuntu 上的分析报告回填项目）。

新增/修改文件一览：

```
shared/film_studio/auth.py                    新增：令牌解析与校验
shared/film_studio/config.py                  新增 orchestrator/ingest/ticker/bindings 等配置项
gateway/gateway/orchestrator_client.py        新增：真实 HTTP 编排器客户端
gateway/gateway/main.py                       改用 build_gpu_client；新增素材上传接口
gateway/gateway/auth.py                       改用共享令牌校验
gpu-orchestrator/gpu_orchestrator/main.py     鉴权中间件 + 后台 tick + 执行器路由 + ComfyUI 队列探针
gpu-orchestrator/gpu_orchestrator/executor.py 占位符命令模板 + 输出目录 + RoutedExecutor
gpu-orchestrator/gpu_orchestrator/comfy_executor.py  新增：H3 渲染执行器
comfyui-adapter/comfyui_adapter/client.py     令牌、超时、/queue 删除、/interrupt
dsh-plugin/src/gateway-client.mjs             远程网关白名单
dsh-plugin/src/index.mjs                      远程开关、令牌变量名、超时
config/film-studio.lan.example.yaml           新增：内网部署配置样例
deploy/systemd/film-gateway-lan.service       新增：对 LAN 监听的网关单元
scripts/check-remote.py                       新增：客户端连通性体检
scripts/import-analysis.py                    新增：分析报告回填
docs/remote-lan.md                            本文
```

对应测试：`shared/tests/test_auth.py`、`gateway/tests/test_orchestrator_client.py`、`gpu-orchestrator/tests/test_executor.py`，以及插件里的远程网关用例。

---

## 3. Ubuntu 侧部署

以下命令都在 GPU 服务器上执行，路径按需替换。

### 3.1 代码与虚拟环境

服务以 `filmstudio` 用户运行（systemd unit 里写的就是它），所以目录和虚拟环境都归它所有：

```bash
sudo useradd --system --shell /bin/bash filmstudio 2>/dev/null || true
sudo git clone https://github.com/AI-Scarlett/dsh-ai-film-studio.git /opt/film-studio
sudo -u filmstudio python3 -m venv /opt/film-studio/.venv
sudo -u filmstudio /opt/film-studio/.venv/bin/pip install -r /opt/film-studio/requirements-dev.txt
sudo mkdir -p /data/film-studio/{projects,analysis,renders,ingest,temp} /opt/film-studio/{logs,config}
sudo chown -R filmstudio:filmstudio /opt/film-studio /data/film-studio
```

先做只读盘点，确认机器上真实的 Python、ComfyUI 地址、workflow 路径：

```bash
sudo -u filmstudio python3 scripts/inventory.py --output /tmp/film-inventory.json
cat /tmp/film-inventory.json
```

### 3.2 两个令牌

网关对外用 `FILM_STUDIO_API_TOKEN`，网关调编排器用 `FILM_STUDIO_ORCHESTRATOR_TOKEN`。生成一次，两边一致：

```bash
openssl rand -hex 32   # 网关令牌
openssl rand -hex 32   # 编排器令牌
sudo tee /opt/film-studio/config/film-studio.env >/dev/null <<'EOF'
FILM_STUDIO_API_TOKEN=把第一个值粘贴到这里
FILM_STUDIO_ORCHESTRATOR_TOKEN=把第二个值粘贴到这里
EOF
sudo chmod 600 /opt/film-studio/config/film-studio.env
```

也可以用文件形式（代码同时支持 `VAR` 和 `VAR_FILE`）：

```bash
sudo install -m 600 /dev/null /opt/film-studio/config/api-token
echo 网关令牌 | sudo tee /opt/film-studio/config/api-token >/dev/null
```

> 不要设置 `FILM_STUDIO_ALLOW_INSECURE_LOCAL=1`，那是给纯回环调试用的；一旦网关能被别的机器访问，它等于关掉鉴权。

### 3.3 配置

```bash
cp config/film-studio.lan.example.yaml config/film-studio.yaml
```

必须按真实值改的项：

- `paths.script_ai_command`：启动你现有 Script AI 的命令（argv 列表，不是 shell 字符串），用占位符接参：
  ```yaml
  script_ai_command:
    - /opt/script-ai/.venv/bin/python
    - run.py
    - --video
    - "{video}"
    - --output
    - "{output_dir}"
  ```
  占位符里 `{output_dir}` 是编排器自动创建的任务目录（`/data/film-studio/analysis/<project>/<task>/`）。
- `profiles.h3_fl2va.workflow_file` / `bindings`：真实 H3 workflow JSON 和它的输入节点号。没填就会以 `workflow_missing` / `bindings_missing` 拒绝，而不是瞎猜一个节点。
- `profiles.*.estimated_peak_mb`：**先保持 `null`**。调度器在真实测量前会以 `peak_unmeasured` 拒绝启动 GPU 任务，这是刻意的门禁。测出来之后：
  ```bash
  curl -s -X POST -H "Authorization: Bearer $FILM_STUDIO_API_TOKEN" \
    -H 'content-type: application/json' \
    -d '{"profile":"qwen3_vl_4b","peak_mb":9000}' \
    http://127.0.0.1:8780/api/gpu/benchmarks
  ```
- `comfyui.base_url`：如果 ComfyUI 和编排器在同一台机器，保持 `http://127.0.0.1:8188`，**不要**为了“远程调用”把它改成 LAN 地址，同机回环最快也最安全。

### 3.4 启动

仓库自带的 unit 假设了 `/opt/film-studio/gateway/.venv` 等多套虚拟环境；如果你按 3.1 只建了一个 `.venv`，把 `ExecStart` 改成：

```ini
ExecStart=/opt/film-studio/.venv/bin/python -m uvicorn --factory gateway.main:create_app --host 0.0.0.0 --port 8780
ExecStart=/opt/film-studio/.venv/bin/python -m uvicorn gpu_orchestrator.main:app --host 127.0.0.1 --port 8765
```

`gateway.main` 故意不提供模块级 `app`（否则 `import` 就会创建项目目录），所以网关必须用 `--factory gateway.main:create_app` 启动；旧写法 `gateway.main:app` 会直接 `TypeError`，这也是原仓库 unit 起不来的原因之一。

（`gpu-orchestrator` 的 `PYTHONPATH` 需要包含 `shared:gpu-orchestrator:comfyui-adapter`，unit 里已经写好。）

```bash
sudo cp deploy/systemd/film-gpu-orchestrator.service /etc/systemd/system/
sudo cp deploy/systemd/film-gateway-lan.service /etc/systemd/system/   # 仅 LAN 直连时用
sudo systemctl daemon-reload
sudo systemctl enable --now film-gpu-orchestrator film-gateway-lan
sudo journalctl -u film-gpu-orchestrator -u film-gateway-lan -f
```

先冒烟再上真模型：

```bash
# 假 GPU + 干跑执行器，验证网关→编排器→任务流转
FILM_STUDIO_FAKE_GPU=1 FILM_STUDIO_DRY_RUN=1 /opt/film-studio/.venv/bin/python -m uvicorn gpu_orchestrator.main:app --port 8765
```

### 3.5 监听与防火墙（只在需要 Windows 直连时）

本机实测：网关只监听 Tailscale 地址 `100.106.208.57:8780`，同一内网的机器直连 `192.168.3.26:8780` 是连不上的（`ss` 里只有 `100.106.208.57:8780`）。要让不装 Tailscale 的电脑直接走内网，把 systemd 的 `--host` 换成 `0.0.0.0`（或只绑内网地址 `192.168.3.26`）：

```bash
sudo sed -i 's/--host 100.106.208.57/--host 0.0.0.0/' /etc/systemd/system/film-gateway.service
sudo systemctl daemon-reload
sudo systemctl restart film-gateway
ss -lntp | grep -E '8780|8765'
```

从别的内网机器验证：

```bash
curl -s http://192.168.3.26:8780/health
# {"ok":true,"service":"film-gateway"}
```

`0.0.0.0` 会同时暴露在 Tailscale 和内网，但网关仍然要求 Bearer Token；只想给内网就把 `0.0.0.0` 换成 `192.168.3.26`（Tailscale 客户端会连不上，按需取舍）。**8765 必须保持 `127.0.0.1`，不要跟着改。**

ComfyUI 本来就监听 `0.0.0.0:8188`，所以内网机器可以直接看 `http://192.168.3.26:8188/queue`；工作台的「ComfyUI 队列」也是通过网关主机名 + 8188 读的。

如果启用了 ufw，再放行办公网段到 8780：

```bash
sudo ufw allow from 192.168.3.0/24 to any port 8780 proto tcp
sudo ufw status verbose
```

`ss` 的输出：8780 可以是 `0.0.0.0:8780`，**8765 必须是 `127.0.0.1:8765`**。

如果要走公网/不可信网段，别直接开 8780，用 nginx/Caddy 加 TLS 反代（注意上传要放大 body 限制）：

```nginx
server {
  listen 443 ssl;
  server_name film.lan;
  ssl_certificate     /etc/ssl/film/fullchain.pem;
  ssl_certificate_key /etc/ssl/film/privkey.pem;
  client_max_body_size 8g;
  proxy_request_buffering off;
  proxy_read_timeout 3600;
  location / {
    proxy_pass http://127.0.0.1:8780;
    proxy_set_header Host $host;
    proxy_set_header Authorization $http_authorization;
  }
}
```

### 3.6 服务器本机自测

令牌文件是 root 600，用 root shell 读取后再 curl：

```bash
sudo bash -c 'set -a; . /opt/film-studio/config/film-studio.env; set +a;
  curl -s http://127.0.0.1:8780/health; echo;
  curl -s -H "Authorization: Bearer $FILM_STUDIO_API_TOKEN" http://127.0.0.1:8780/api/projects; echo;
  curl -s -H "Authorization: Bearer $FILM_STUDIO_API_TOKEN" http://127.0.0.1:8780/api/gpu/status'
```

`/api/gpu/status` 里 `mode` 不应再出现 `gateway_local_stub`；出现就说明 `orchestrator.mode` 还是 `local`。

---

### 3.7 升级到 0.7.0：业务流程闭环所需的网关改动

0.7.0 把「项目/剧本 → 审核 → 拆解 → 分镜工坊提示词 → 回填」串成一条链。浏览器插件会自动带上 `knownAssets` / `planShots`，但网关必须同步这两个文件，否则审核门禁、拆解去重和批量回填不会生效：

```powershell
# 在 Windows 仓库根目录执行；会先检查 SSH，再复制两个文件并重启网关
pwsh -File scripts/deploy-gateway.ps1
# 内网直连时：pwsh -File scripts/deploy-gateway.ps1 -TargetHost 192.168.3.26 -User admin1
```

手工等价命令：

```bash
scp shared/film_studio/repository.py admin1@100.106.208.57:/home/admin1/film-studio/shared/film_studio/repository.py
scp gateway/gateway/main.py        admin1@100.106.208.57:/home/admin1/film-studio/gateway/gateway/main.py
ssh admin1@100.106.208.57 "sudo systemctl restart film-gateway && curl -s http://100.106.208.57:8780/health"
```

验证新接口已生效（应返回 200/422，而不是 404）：

```bash
T=$(cat ~/.dsh/film-studio.token)
curl -s -o /dev/null -w "%{http_code}\n" -X POST \
  -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
  -d '{"shots":[]}' http://100.106.208.57:8780/api/projects/anything/shots/apply
```

旧网关仍可评分、优化和生成提示词；只有「写入项目」「批量回填」会受门禁/404 影响。回填在旧网关上会退化为逐镜调用 `film_update_shot`，但拆解镜头不会去重，建议升级后再做正式拆解。

## 4. Windows / DSH 侧

### 4.1 插件配置

插件入口 `dsh-plugin/package.json` 已声明 `dsh.bundle`，按 DSH 的 bundle 安装方式装进 profile 后，在 profile 配置里（仓库样例是 `dsh-plugin/cordis.patch.yml`）改成：

```yaml
- insert:
    - id: dsh-ai-film-studio
      name: dsh-ai-film-studio
      config:
        gatewayBaseUrl: http://127.0.0.1:8780      # SSH 隧道；内网直连写 http://192.168.3.26:8780
        allowRemoteGateway: true                   # 直连才需要；隧道到 localhost 不需要
        allowedGatewayHosts: ["192.168.3.26"]      # 直连时建议写死
        requestTimeoutMs: 30000                    # 分析和渲染是排队任务，接口本身很快；上传另算
        # comfyuiBaseUrl: http://192.168.3.26:8188 # 仅当 ComfyUI 不在网关同一台机器时写
```

不装 Tailscale 的电脑只需要能访问网关的 8780（上传/分析/渲染）和 ComfyUI 的 8188（预览与队列）；DSH 的 Host 自己在服务端调用网关，浏览器只连 DSH。

### 4.2 令牌

插件从环境变量读令牌，变量名由 `gatewayTokenEnv` 指定（默认 `FILM_STUDIO_API_TOKEN`）：

```powershell
setx FILM_STUDIO_API_TOKEN "和 Ubuntu 上完全一致的值"
```

`setx` 之后要重开 DSH 进程才生效。

### 4.3 体检脚本

在仓库根目录（Windows 上也有 Python）：

```powershell
$env:FILM_STUDIO_API_TOKEN="..."
# SSH 隧道场景
python scripts/check-remote.py --base-url http://127.0.0.1:8780
# 直连场景
python scripts/check-remote.py --base-url http://192.168.1.50:8780
```

它会按 健康检查 → 鉴权 → 编排器 的顺序逐项报告，并把 `401/503/连接超时/还是 stub` 分别翻译成具体修法。

### 4.4 手工验证

```powershell
$h = @{ Authorization = "Bearer $env:FILM_STUDIO_API_TOKEN" }
Invoke-RestMethod -Uri http://127.0.0.1:8780/health
Invoke-RestMethod -Uri http://127.0.0.1:8780/api/gpu/status -Headers $h
```

---

## 5. 视频怎么过去、结果怎么回来

### 5.1 上传（视频在 Windows 上）

网关会把请求体流式写入 `paths.ingest_root`，不会整个读进内存：

```powershell
Invoke-RestMethod -Method Post -Headers $h -ContentType application/octet-stream `
  -InFile E:\clips\shot01.mp4 `
  -Uri "http://127.0.0.1:8780/api/projects/project_xxx/assets/upload?kind=video&filename=shot01.mp4"
```

返回里有服务器侧的 `path` 和 `sha256`，后续 `POST /api/analysis?video_path=...` 用这个路径。

### 5.2 共享目录（视频很大、不想走 HTTP）

SMB/NFS 把 Ubuntu 的 `/data/film-studio` 挂到 Windows（例如 `Z:`），但**传给网关的必须是 Ubuntu 上的路径**（`/data/film-studio/ingest/...`）。`paths.path_map` 预留给需要双向改写的场景，目前只在配置里占位，没有隐式转换——路径写错会直接报 `video_missing`。

### 5.3 分析闭环

下面用 `T` 代表网关令牌（`T=$FILM_STUDIO_API_TOKEN`）。

```bash
# 1) 提交（video_path 是 Ubuntu 上的路径）
curl -s -X POST -H "Authorization: Bearer $T" \
  "http://127.0.0.1:8780/api/analysis?project_id=project_xxx&video_path=/data/film-studio/ingest/project_xxx/upl_xxx-shot01.mp4"

# 2) 轮询任务，任务完成后 result 里带 output_dir / analysis_path
curl -s -H "Authorization: Bearer $T" http://127.0.0.1:8780/api/gpu/tasks/task_xxx

# 3) 把报告解析成项目分析文档并回填（Markdown 或已生成的 analysis.json）
python3 scripts/import-analysis.py \
  --project-id project_xxx \
  --report /data/film-studio/analysis/project_xxx/task_xxx/report.md
```

### 5.4 渲染结果

ComfyUI 跑完后，任务 `result.output_files[].view_url` 指向 `comfyui.base_url` 的 `/view`，默认是 `127.0.0.1:8188` —— **从 Windows 打不开**。两条路：

- 在 Ubuntu 上用 nginx 把 `/comfyview/` 反代到 `127.0.0.1:8188/view`，并给渲染产物目录做只读静态映射（推荐，产物本来就在磁盘上）；
- 或者让 CPU worker / ffmpeg 把成片拷到 `/data/film-studio/renders/`，再由共享目录或带鉴权的下载接口取回。

现在没有“渲染产物下载接口”，这是下一步要补的（见第 8 节）。

---

## 6. 安全清单

- 只对外开放 **8780**（或干脆只开 22 走隧道）。`8188`（ComfyUI）、`8765`（编排器）、`6379`（Redis）、`5432`（Postgres）、`11434`（Ollama）一个都不要暴露。
- 两个令牌分开：客户端令牌泄漏只能操作项目 API，不能直接给 GPU 排队。
- 令牌写进 `config/film-studio.env`（600 权限）+ systemd `EnvironmentFile`，不要写进 YAML 提交到 git。
- 非回环地址一律走 TLS 或 SSH 隧道；插件的 `resolveBaseUrl` 会拒绝 `http://user:pass@...` 这种把凭据塞进 URL 的写法。
- 网关的 `/api/gpu/*` 是直通编排器的，等同于调度权限；不要把 8780 暴露给不受信任的人。
- 轮换令牌：改 `film-studio.env` → `systemctl restart film-gateway-lan film-gpu-orchestrator` → 更新 Windows 的 `FILM_STUDIO_API_TOKEN`。客户端每次请求都会重新读环境变量/令牌文件，不需要改代码。

---

## 7. 排障

| 现象 | 原因 | 处理 |
|------|------|------|
| `check-remote` 在 `/health` 就超时 | 网关没监听 0.0.0.0 / 防火墙拦了 / 地址写错 | `ss -lntp \| grep 8780`、`ufw status`、确认 unit 的 `--host` |
| `/api/projects` 返回 401 | 两边令牌不一致 | 比对 env 文件与 Windows 环境变量，注意尾部空格/引号 |
| 返回 503 `auth_unconfigured` | 服务器没设 `FILM_STUDIO_API_TOKEN`（或 `_FILE` 指向的文件不可读） | 检查 `EnvironmentFile` 和文件权限 |
| `/api/gpu/status` 里 `mode=gateway_local_stub` | `orchestrator.mode` 还是 `local` | 改配置为 `http` 并重启网关 |
| `/api/gpu/status` 报 `orchestrator_unreachable` | 编排器没起 / 端口不是 8765 | `systemctl status film-gpu-orchestrator`、看 journal |
| 任务一直 `queued` | ticker 被 `FILM_STUDIO_DISABLE_TICKER=1` 关了 | 去掉该环境变量重启编排器 |
| 任务 `blocked` + `peak_unmeasured` | 没测显存峰值 | 用 `/api/gpu/benchmarks` 记录真实值 |
| 任务 `failed` + `worker_unconfigured` | `script_ai_command` 为空 | 填真实启动命令 |
| `bindings_missing` / `workflow_missing` | H3 workflow 未盘点 | 填 `workflow_file` 和 `bindings` |
| 渲染完成但 `view_url` 打不开 | `view_url` 指向回环 ComfyUI | 见 5.4，反代或拷贝产物 |

---

## 8. 仍然需要人工盘点 / 尚未自动化的部分

1. **真实 Script AI 启动命令**：仓库拒绝猜测。它必须接收 `--video`、`--output`（或用占位符适配成你现有 CLI 的形状）。
2. **H3 workflow 的节点号**：`bindings` 必须对应真实 workflow 的 `node_id` + `field`，否则提交前就会 409。
3. **显存峰值**：`estimated_peak_mb` 为空时调度器拒绝 GPU 任务，这是有意的安全门禁。
4. **渲染产物回传**：已加 `GET /api/comfy/view` 代理（见 10.6），`view_url` 仍保留 ComfyUI 原始地址。
5. **Redis / PostgreSQL 未接入**：配置里有，代码目前仍是内存队列 + 文件仓库 + JSON 任务日志。单机单卡够用，多客户端重启后任务不会恢复。
6. **`paths.path_map` 只是占位**：路径改写没有隐式实现，跨机器一律用 Ubuntu 侧路径。
7. **ComfyUI 取消**：默认只从队列删除；已在跑的任务不会被 `/interrupt`（需要显式开 `comfyui.interrupt_on_cancel: true`，因为会打断同一张卡上的其它工作）。

---

## 9. 如果你坚持把网关放在 Windows

技术上可行（`orchestrator.mode: http` + `orchestrator.url: http://192.168.1.50:8765`），但代价是：

- 编排器要对 Windows 暴露 8765，并配 `FILM_STUDIO_ORCHESTRATOR_TOKEN`；
- 所有 `video_path`、`workflow_file`、`projects_root` 都要在两边同时存在（SMB/NFS 挂载），否则 `video_missing`；
- 项目数据落在 Windows，Ubuntu 上的渲染产物还得再同步回来；
- 分析/渲染的输出目录语义会被拆成两台机器的路径。

所以推荐顺序是：**SSH 隧道（最省事）→ LAN + 防火墙 + TLS（多客户端）→ 网关放 Windows（不推荐）**。前两种都不需要改代码，只需要改配置和环境变量；代码改动已经在仓库里了。

---

## 10. 实测部署记录：Tailscale + Ubuntu（2026-12-01）

这一节记录一次真实落地，配置见 `config/film-studio.ubuntu.yaml`，systemd 单元见 `deploy/systemd/film-orchestrator.service` 与 `film-gateway-tailscale.service`。

### 10.1 机器与现状

| 项 | 值 |
|---|---|
| Tailscale | `100.106.208.57 admin1-B760M-H-DDR4`（本机 `100.74.68.5`） |
| 系统 | Ubuntu 22.04.4 LTS，内核 6.5，20 核 / 46 GiB |
| GPU | RTX 5060 Ti 16311 MiB，驱动 580.178.04 |
| ComfyUI | 0.46.0，`/home/admin1/ComfyUI/ComfyUI`，用户手工启动（`--listen 0.0.0.0 --port 8188 --vram-headroom 1.5`） |
| Script AI | `/home/admin1/AI/ScriptAI`，自带 venv（torch 2.14 / transformers 5.20 / gradio 6.32） |
| 模型 | Qwen3-VL-4B 4bit、MiniMax-H3 fl2va/ref2va int8、Qwen3-VL-32B 文本编码器 |
| 数据盘 | 根盘只剩 20G；`/media/admin1/文档` 311G → `/data/film-studio` 软链 |
| 部署位置 | 代码 `/home/admin1/film-studio`，服务用户 `admin1` |

### 10.2 服务形态

```bash
systemctl status film-orchestrator film-gateway
ss -lntp | grep -E '8780|8765'
# 127.0.0.1:8765 编排器（只回环）
# 100.106.208.57:8780 网关（只 Tailscale，ufw 未开也不需要开）
```

`ufw` 保持 inactive：网关绑定的是 tailscale 地址，LAN（192.168.3.0/24）根本连不上。

### 10.3 Script AI 怎么接（不改它一行代码）

ScriptAI 只有 Gradio UI 和写死路径的 `generate_script.py`，没有 CLI。`scripts/script_ai_worker.py` 导入它现有的 `app/web_ui.py`（复用 Whisper + 4bit Qwen3-VL 和原有 prompt）：新版优先调用 `analyze_file()`，旧版回退 `analyze_video()`；把返回的 Markdown（新版同时含「剧本」与「分镜剧本」两段，旧版是「🎥 分镜 / 💬 台词」）转成 Film Studio 报告格式，写出 `analysis.json`，并把原始文档另存为 `script_ai.md`。

分析完成后 worker 会带着 `FILM_STUDIO_API_TOKEN` 直接调网关的 `POST /api/projects/{id}/analysis` 自动回填报告（按任务号幂等，重试不会重复导入）；网关不可达时只打印提示并把文件留在任务目录，不影响分析任务本身算成功。设置 `FILM_STUDIO_IMPORT_ANALYSIS=0` 可以关闭自动回填。

所以配置里 `script_ai_command` 是：

```yaml
script_ai_command:
  - /home/admin1/AI/ScriptAI/.venv/bin/python
  - /home/admin1/film-studio/scripts/script_ai_worker.py
  - --video
  - "{video}"
  - --output
  - "{output_dir}"
  - --project-id
  - "{project_id}"
```

编排器起子进程 → 模型加载 → 分析 → 退出释放显存（实测峰值 **4860 MiB**）。

### 10.3.1 Script AI UI 常驻时的释放规则

Script AI 的 Gradio UI（`app/web_ui.py`）会一直占一份 Qwen 权重（约 4GB）。编排器在任务结束时会扫描 GPU 上的 compute 进程，把不在允许列表里的当成「泄漏的 worker」，于是每次分析结束都会进入 `recovery_required`，必须手动重置。

所以 `gpu.allowed_gpu_processes` 除了 ComfyUI 的 `--port 8188`，还要加上 Script AI UI：

```yaml
gpu:
  allowed_gpu_processes:
    - cmdline_contains: "--port 8188"
    - cmdline_contains: "web_ui.py"
```

改完配置需要重启编排器：`sudo systemctl restart film-orchestrator`。

另外两点：

- worker 完成分析后会用 `os._exit()` 立即退出。torch/CUDA/Gradio 可能留下非 daemon 线程，普通退出会让进程挂住、一直占着 GPU 锁；`analysis.json` 和日志都在退出前 flush 过。
- 出 H3（14GB）前先关掉 Script AI UI 释放它占的 4GB，否则显存准入会判 `insufficient_vram`。

### 10.4 H3 workflow 怎么来（关键坑）

ComfyUI 的 `user/default/workflows/*.json` 是 **UI 图**（子图 + widgets），`POST /prompt` 要的是 **API 图**，两者不能直接互转。可行的办法是从 `/history` 里已经成功跑过的任务取出当时提交的 API 图：

```bash
python scripts/build_h3_workflow.py --mode fl2va --megapixels 0.4 --output workflows/h3_fl2va.json
python scripts/build_h3_workflow.py --mode ref2va --output workflows/h3_ref2va.json
```

它同时会打印出绑定表（prompt / seed / duration / reference 的节点号），直接贴进 `profiles.*.bindings`。实测得到的绑定：

| profile | prompt | seed | 秒数 | 参考图 |
|---|---|---|---|---|
| `h3_fl2va`（图生视频，单首帧） | `140:131` / `prompt` | `140:129` / `noise_seed` | `140:133` / `value` | `900` / `image`（模板里新加的 LoadImage） |
| `h3_ref2va`（参考生视频，2 张） | `138` / `value` | `129` / `noise_seed` | `132` / `value` | `137`、`139` / `image` |

参考图会由编排器复制进 ComfyUI 的 `input/`（`comfyui.input_dir`），因为 `LoadImage` 只认自己的输入目录。

### 10.5 实测数据与门禁

| 任务 | 实测显存峰值 | 配置值 | 结果 |
|---|---|---|---|
| Qwen3-VL 分析（20s 视频，4 个分镜） | 4860 MiB | 5100 | 成功，约 2.5 分钟 |
| H3 fl2va 渲染（480p，4-5s） | 14041 MiB | 14000 | 成功，约 2 分钟，输出 1.5-1.9 MB mp4 |

16G 卡余量很小：`safety_reserve_mb` 调到 512，`switch_min_free_mb` 8192，否则任务会被自己的门禁挡住。

### 10.6 验证过的完整链路

1. Windows 上传 20s 视频 → `/api/projects/{id}/assets/upload`（1.8 MB，流式落盘）。
2. 提交分析 → 轮询 `completed` → `analysis.json` 落地 → `import-analysis.py --file` 回填 4 个带时间戳/对白的镜头。
3. 建镜头（首帧参考图 + prompt + seed + 4s）→ 渲染 `completed`。
4. `GET /api/shots/{id}/renders` 返回 `status=completed` 和 `output_files`。
5. 从 Windows 通过网关代理下载成片：`GET /api/comfy/view?filename=...&subfolder=video&type=output` → 1.5 MB mp4（`ftyp` 头正确）。
6. 用仓库里的 `dsh-plugin` 客户端（Node）直接跑通同样的调用，白名单对 `10.0.0.9` 正确返回 `GATEWAY_HOST_NOT_ALLOWED`。

### 10.7 这次的实测把哪些代码问题暴露并修掉了

| 问题 | 现象 | 修复 |
|---|---|---|
| 任务日志从不落盘 | 重启编排器后 `/api/gpu/tasks/{id}` 404，渲染记录永远 `queued` | `_event()` 里持久化 `JsonTaskStore` |
| 桌面图形进程被当成"泄漏的 GPU 进程" | 分析完成后立刻 `recovery_required` | 只统计 compute 进程（`_compute_processes`） |
| 操作员自己的 ComfyUI 被当成泄漏 | 同上 | `gpu.allowed_gpu_processes`（按 pid 或 `/proc` cmdline 匹配） |
| 卸载模型后显存释放有延迟 | 任务 `insufficient_vram` / `VRAM did not return` | `post_prepare_wait_seconds` / `post_release_wait_seconds` 轮询等待 |
| 渲染结果拿不到 | `view_url` 指向回环 | `GET /api/comfy/view` 网关代理 + renders 接口合并任务状态 |
| 网关没有模块级 app | systemd 起不来 | `--factory gateway.main:create_app` |

### 10.8 运维命令

```bash
# 状态
curl -s -H "Authorization: Bearer $T" http://100.106.208.57:8780/api/gpu/status
# 恢复（卡在 recovery_required 时，先修好 GPU 再清）
curl -s -X POST -H "Authorization: Bearer $T" "http://100.106.208.57:8780/api/gpu/recovery/reset?reason=manual"
# 维护模式（自己要用 ComfyUI 时）
curl -s -X POST -H "Authorization: Bearer $T" http://100.106.208.57:8780/api/gpu/maintenance
curl -s -X POST -H "Authorization: Bearer $T" http://100.106.208.57:8780/api/gpu/maintenance/exit
# 日志
journalctl -u film-orchestrator -u film-gateway -f
```

### 10.9 仍需手工做的一步

`dsh-plugin` 目前只是源码，**没有装进这个 DSH profile**。装的时候把插件目录加进 profile 依赖，并在 patch 里写：

```yaml
- insert:
    - id: dsh-ai-film-studio
      name: dsh-ai-film-studio
      config:
        gatewayBaseUrl: http://100.106.208.57:8780
        allowRemoteGateway: true
        allowedGatewayHosts: ["100.106.208.57"]
        requestTimeoutMs: 30000
```

令牌用 `setx FILM_STUDIO_API_TOKEN "<网关令牌>"`，重开 DSH 生效。装完就可以在对话里直接调 `film_create_project`、`gpu_get_status` 等工具。

