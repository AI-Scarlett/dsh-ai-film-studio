#!/usr/bin/env python3
"""P0 inventory helper.

This script only reads the local machine and writes a report. It does not
install packages, stop services, or change ComfyUI / Script AI.
"""

import argparse
import json
import os
import platform
import shutil
import subprocess
from pathlib import Path


def run(argv):
    try:
        completed = subprocess.run(argv, capture_output=True, text=True, timeout=20, check=False)
    except Exception as exc:  # noqa: BLE001
        return {"argv": argv, "error": str(exc)}
    return {"argv": argv, "returncode": completed.returncode, "stdout": completed.stdout[-4000:], "stderr": completed.stderr[-2000:]}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    report = {
        "platform": platform.platform(),
        "python": platform.python_version(),
        "commands": {
            "nvidia_smi": run(["nvidia-smi"]),
            "ffmpeg": run([shutil.which("ffmpeg") or "ffmpeg", "-version"]),
        },
        "env_presence": {
            "FILM_STUDIO_CONFIG": bool(os.environ.get("FILM_STUDIO_CONFIG")),
            "FILM_STUDIO_API_TOKEN": bool(os.environ.get("FILM_STUDIO_API_TOKEN")),
        },
        "note": "Fill script_ai_command, workflow_file, and estimated_peak_mb only from this machine's evidence.",
    }
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(output)


if __name__ == "__main__":
    main()
