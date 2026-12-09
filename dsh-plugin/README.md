# dsh-ai-film-studio

DSH sidebar workbench for the AI short-drama pipeline.

The plugin is **standalone by default**: the Host embeds the project backend, so
there is no separate FastAPI gateway and no token to configure. Projects live
under `$DSH_HOME/film-studio-data` (Windows: `%USERPROFILE%\.dsh\film-studio-data`).

## Install

```text
github:AI-Scarlett/dsh-ai-film-studio
```

Open **影视工作室** and create a project. No gateway process is needed.

## Current scope

```text
project → screenplay → AI review → breakdown → shot assets → shot prompts → write back
```

Video analysis, ComfyUI and GPU rendering have been removed.

## Architecture

- Host: `src/index.mjs` (tools + same-origin bridge), `src/local-backend.mjs`
  (embedded project/screenplay/version backend), `src/proxy.mjs`
- AI: `src/llm.mjs` (DSH `ctx.llm` bridge), `src/ai.mjs` (score, doctor,
  decompose, writer), `src/narrative.mjs` (narrative design + genre matrix)
- Storyboard Studio (merged): `src/storyboard/`, `src/storyboard-routes.mjs`
- Client: `src/client.js` (sidebar + workbench page)

## Optional remote gateway

Only if you deliberately point at an older external gateway:

```yaml
mode: remote
gatewayBaseUrl: http://your-gateway:8780
allowRemoteGateway: true
allowedGatewayHosts:
  - your-gateway
```

Remote mode also needs the same token file on both sides. Default local mode
does not read a token.
