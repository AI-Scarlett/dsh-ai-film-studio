#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PYTHONPATH="$ROOT/shared:$ROOT/gateway:$ROOT"
cd "$ROOT"
python3 -m pytest shared/tests gateway/tests
(cd "$ROOT/dsh-plugin" && node --test test/*.test.js)
