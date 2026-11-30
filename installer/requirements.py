"""Dependency and model inventory for installation.

Detection is read-only. Installation commands are explicit, and model weights
are never downloaded automatically: the existing Qwen3-VL-4B and MiniMax-H3
files must be discovered or supplied by the operator.
"""

from pathlib import Path


REQUIREMENTS = [
    {
        "id": "python",
        "kind": "program",
        "required": True,
        "min_version": "3.11",
        "binaries": ["python3"],
        "install": {
            "apt": ["sudo", "apt-get", "update"],
            "apt_install": ["sudo", "apt-get", "install", "-y", "python3.11", "python3.11-venv", "python3-pip"],
        },
    },
    {
        "id": "ffmpeg",
        "kind": "program",
        "required": True,
        "binaries": ["ffmpeg", "ffprobe"],
        "install": {"apt_install": ["sudo", "apt-get", "install", "-y", "ffmpeg"]},
    },
    {
        "id": "postgresql",
        "kind": "service",
        "required": True,
        "binaries": ["psql"],
        "install": {"apt_install": ["sudo", "apt-get", "install", "-y", "postgresql", "postgresql-contrib"]},
    },
    {
        "id": "redis",
        "kind": "service",
        "required": True,
        "binaries": ["redis-server"],
        "install": {"apt_install": ["sudo", "apt-get", "install", "-y", "redis-server"]},
    },
    {
        "id": "nvidia_driver",
        "kind": "program",
        "required": True,
        "binaries": ["nvidia-smi"],
        "install": {"manual": "Install the existing machine's NVIDIA driver. Do not replace a working driver automatically."},
    },
    {
        "id": "git",
        "kind": "program",
        "required": True,
        "binaries": ["git"],
        "install": {"apt_install": ["sudo", "apt-get", "install", "-y", "git"]},
    },
    {
        "id": "node",
        "kind": "program",
        "required": False,
        "binaries": ["node"],
        "install": {"manual": "Install Node.js 20+ only if the DSH plugin tests will run on this machine."},
    },
    {
        "id": "qwen3_vl_4b",
        "kind": "model",
        "required": True,
        "markers": ["Qwen3-VL-4B", "qwen3-vl-4b", "Qwen3-VL"],
        "install": {"manual": "Point config.paths.model_root at the existing Qwen3-VL-4B weights. Automatic weight download is disabled."},
    },
    {
        "id": "minimax_h3",
        "kind": "model",
        "required": True,
        "markers": ["MiniMax-H3", "minimax-h3", "Hailuo"],
        "install": {"manual": "Keep the existing MiniMax-H3 weights. Do not download or move them during install."},
    },
    {
        "id": "comfyui",
        "kind": "program",
        "required": True,
        "markers": ["ComfyUI", "main.py"],
        "install": {"manual": "Use the existing ComfyUI installation. A fresh install command is available only with --allow-new-comfyui."},
    },
    {
        "id": "script_ai",
        "kind": "program",
        "required": True,
        "markers": ["script_ai", "ScriptAI", "script-ai"],
        "install": {"manual": "Script AI is an existing local program. Provide its root and argv; do not replace its Python environment."},
    },
    {
        "id": "h3_workflows",
        "kind": "workflow",
        "required": True,
        "markers": ["FL2VA", "Ref2VA"],
        "install": {"manual": "Back up and reference the existing FL2VA and Ref2VA workflow JSON files."},
    },
]


def parse_version(text):
    digits = []
    for part in text.replace("-", ".").split("."):
        number = "".join(ch for ch in part if ch.isdigit())
        if not number:
            break
        digits.append(int(number))
    return tuple(digits[:3])


def version_ok(found, minimum):
    if not minimum:
        return True
    return parse_version(found) >= parse_version(minimum)


def discover_files(roots, markers, limit=2000):
    found = []
    for root in roots:
        path = Path(root)
        if not path.exists():
            continue
        count = 0
        if path.is_file():
            found.append(str(path))
            continue
        for child in path.rglob("*"):
            count += 1
            if count > limit:
                break
            name = child.name
            if any(marker.lower() in name.lower() for marker in markers):
                found.append(str(child))
                if len(found) >= 20:
                    return found
    return found
