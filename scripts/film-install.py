#!/usr/bin/env python3
"""Detect local dependencies and optionally run the safe install commands.

Default mode is detection only. Pass --apply to run commands that install
missing Ubuntu packages and the Film Studio virtualenv. Model weights are
never downloaded by this command.
"""

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from film_studio.config import load_config
from installer.detect import detect, install_plan


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", default=str(ROOT / "config" / "film-studio.example.yaml"))
    parser.add_argument("--output", default="")
    parser.add_argument("--apply", action="store_true", help="run safe install commands for missing programs")
    parser.add_argument("--allow-new-comfyui", action="store_true", help="clone a separate ComfyUI if none is found")
    args = parser.parse_args()
    config = load_config(args.config)
    report = detect(config)
    plan = install_plan(report, allow_new_comfyui=args.allow_new_comfyui)
    document = {"report": report, "plan": plan, "applied": []}
    if args.apply:
        for command in plan["commands"]:
            completed = subprocess.run(command["argv"], check=False)
            document["applied"].append({"id": command["id"], "returncode": completed.returncode})
            if completed.returncode != 0:
                break
    text = json.dumps(document, ensure_ascii=False, indent=2)
    if args.output:
        Path(args.output).write_text(text, encoding="utf-8")
    print(text)
    return 0 if report["ready"] or args.apply else 2


if __name__ == "__main__":
    raise SystemExit(main())
