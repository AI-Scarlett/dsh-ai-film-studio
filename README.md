# DSH AI Film Studio

AI 短剧工作台：DSH 侧边栏插件 + Film Studio Gateway。

当前只覆盖：

```text
项目 → 剧本 → AI 审核 → 拆解 → 分镜资产 → 分镜提示词 → 回填项目镜头
```

**视频解析、ComfyUI、GPU 调度和渲染已经从插件与后端移除。**

## 作为 DSH 插件安装

仓库根目录本身就是可安装的 DSH 插件包：

```text
github:AI-Scarlett/dsh-ai-film-studio
```

或：

```text
https://github.com/AI-Scarlett/dsh-ai-film-studio
```

正确仓库名是 `dsh-ai-film-studio`，不是 `app-ai-film-studio`。

根目录的 `package.json` / `cordis.patch.yml` / `src/` 只做入口转发，真正的插件源码在 `dsh-plugin/`。

## 本地运行

插件默认连本机网关 `http://127.0.0.1:8780`。

```powershell
# 1) 令牌
#    写入 ~/.dsh/film-studio.token，或设置 FILM_STUDIO_API_TOKEN
# 2) 启动网关（只含项目/剧本/审核/拆解/提示词）
pwsh -File scripts/run-local-gateway.ps1
# 3) 刷新 DSH 页面，打开侧边栏「影视工作室」
```

配置示例见 `config/film-studio.example.yaml`；本地开发配置是 `config/film-studio.local.yaml`。

## 目录

```text
dsh-plugin/          DSH 插件源码
gateway/             Film Studio Gateway（FastAPI）
shared/              项目仓库、配置、鉴权
config/              网关联调配置
deploy/systemd/      Gateway systemd 单元
scripts/             本地启动/检查/测试脚本
docs/personas.md     12 个虚拟剧组岗位
```

## 测试

```bash
bash scripts/run-tests.sh
```

包含：

- Python：项目/剧本/审核/拆解/版本/令牌
- Node：插件工具目录、剧本审核与质量门禁、拆解、分镜资产/提示词、版本保存、局部保存、连续性

## 已移除

- 视频上传与 Qwen3-VL 视频解析
- Script AI 视频分析适配器
- ComfyUI 适配器与渲染预览
- GPU Orchestrator、显存调度和 GPU 队列
- `h3_fl2va` / `h3_ref2va` 渲染提交
- 相关 systemd 单元、安装器、H3 工作流脚本
