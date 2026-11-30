#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PYTHONPATH="$ROOT/shared:$ROOT/gpu-orchestrator:$ROOT/script-ai-adapter:$ROOT/comfyui-adapter:$ROOT/gateway:$ROOT/cpu-worker:$ROOT"
cd "$ROOT"
python3 -m pytest shared/tests gpu-orchestrator/tests script-ai-adapter/tests comfyui-adapter/tests gateway/tests cpu-worker/tests installer/tests
(cd "$ROOT/dsh-plugin" && node --test test/*.test.js)
