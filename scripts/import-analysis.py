#!/usr/bin/env python3
"""Push a finished Script AI report into the gateway.

The GPU orchestrator runs Script AI on the machine that owns the GPU and
leaves a report in the task's output directory (the task result contains
``output_dir``). This script turns that report into the project analysis
document and posts it to the gateway.

Markdown report (parsed with the same rules as the adapter):

    python scripts/import-analysis.py \
        --base-url http://192.168.1.50:8780 \
        --project-id project_ab12cd34 \
        --report /data/film-studio/analysis/project_ab12cd34/task_xxx/report.md

Already-parsed JSON:

    python scripts/import-analysis.py ... --file .../analysis.json

Run it on the GPU machine (where the file is) or mount that directory on the
client machine. The token is read from FILM_STUDIO_API_TOKEN.
"""

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "shared"))
sys.path.insert(0, str(ROOT / "script-ai-adapter"))

from script_ai_adapter.parser import parse_markdown  # noqa: E402


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default=os.environ.get("FILM_STUDIO_GATEWAY_URL", "http://127.0.0.1:8780"))
    parser.add_argument("--project-id", required=True)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--file", help="path to analysis.json")
    source.add_argument("--report", help="path to the Markdown analysis report")
    parser.add_argument("--video", default=None, help="source video path recorded in the document")
    parser.add_argument("--model", default="Qwen3-VL-4B")
    parser.add_argument("--token-env", default="FILM_STUDIO_API_TOKEN")
    args = parser.parse_args()

    token = os.environ.get(args.token_env) or ""
    if not token:
        print(f"{args.token_env} is not set", file=sys.stderr)
        return 2

    if args.file:
        with open(args.file, "r", encoding="utf-8") as handle:
            document = json.load(handle)
    else:
        report = Path(args.report)
        if not report.is_file():
            print(f"report not found: {report}", file=sys.stderr)
            return 2
        document = parse_markdown(
            report.read_text(encoding="utf-8"),
            project_id=args.project_id,
            video=args.video,
            report_path=str(report),
            model=args.model,
        )
    document["project_id"] = args.project_id

    url = f"{args.base_url.rstrip('/')}/api/projects/{args.project_id}/analysis"
    request = urllib.request.Request(
        url,
        data=json.dumps(document, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            print(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        print(exc.read().decode("utf-8", errors="replace"), file=sys.stderr)
        return 1
    except Exception as exc:  # noqa: BLE001
        print(f"gateway unreachable: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
