# DSH AI Film Studio

AI 短剧工作台：DSH 侧边栏插件 + 内置项目后端。

当前只覆盖：

```text
项目 → 剧本 → AI 审核 → 拆解 → 分镜资产 → 分镜提示词 → 回填项目镜头
```

**视频解析、ComfyUI、GPU 调度和渲染已经从插件与后端移除。**

## 独立运行

插件默认就是独立模式：

- 不需要另外启动 FastAPI Gateway
- 不需要网关令牌
- 不需要配置 `127.0.0.1:8780`
- 项目、剧本、版本、拆解、分镜数据保存在：

```text
$DSH_HOME/film-studio-data
```

Windows 默认是：

```text
C:\Users\<用户>\.dsh\film-studio-data
```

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

安装完成后打开「影视工作室」，直接创建项目即可。

## 可选：连接远程 Gateway

如果确实要连另一台机器上的旧版 Gateway，在插件配置中显式设置：

```yaml
mode: remote
gatewayBaseUrl: http://<gateway-host>:8780
allowRemoteGateway: true
allowedGatewayHosts:
  - <gateway-host>
```

远程模式才需要网关令牌：

```text
~/.dsh/film-studio.token
```

或：

```text
FILM_STUDIO_API_TOKEN
```

默认本地模式不需要令牌。
