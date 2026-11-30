import os
import shutil
import subprocess
from pathlib import Path

from installer.requirements import REQUIREMENTS, discover_files, version_ok


def which(binary):
    return shutil.which(binary)


def command_version(binary):
    path = which(binary)
    if not path:
        return None
    try:
        completed = subprocess.run([path, "--version"], capture_output=True, text=True, timeout=10, check=False)
    except Exception:
        return path
    text = (completed.stdout or completed.stderr or "").strip().splitlines()
    return text[0] if text else path


def detect(config, search_roots=None):
    roots = search_roots or _search_roots(config)
    results = []
    for item in REQUIREMENTS:
        status = _check_item(item, roots)
        results.append(status)
    missing = [item for item in results if item["required"] and item["status"] != "present"]
    return {
        "ready": not missing,
        "results": results,
        "missing_required": [item["id"] for item in missing],
        "search_roots": [str(root) for root in roots],
    }


def install_plan(report, *, allow_new_comfyui=False):
    commands = []
    notes = []
    apt_packages = []
    for item in report["results"]:
        if item["status"] == "present" or not item["required"]:
            continue
        spec = item["install"]
        if "apt_install" in spec and item["id"] in {"ffmpeg", "postgresql", "redis", "git", "python"}:
            apt_packages.extend(spec["apt_install"][4:])
        elif item["id"] == "comfyui" and allow_new_comfyui:
            commands.append({
                "id": "comfyui",
                "argv": ["git", "clone", "https://github.com/comfyanonymous/ComfyUI.git", "/opt/film-studio/third-party/ComfyUI"],
                "effect": "clone a new ComfyUI beside the project; it does not modify an existing production ComfyUI",
            })
        else:
            notes.append({"id": item["id"], "action": spec.get("manual") or "manual confirmation required"})
    if apt_packages:
        commands.insert(0, {
            "id": "apt",
            "argv": ["sudo", "apt-get", "install", "-y", *sorted(set(apt_packages))],
            "effect": "install missing Ubuntu packages",
        })
    commands.append({
        "id": "python_venv",
        "argv": ["python3", "-m", "venv", "/opt/film-studio/.venv"],
        "effect": "create the Film Studio virtualenv without touching Script AI or ComfyUI environments",
    })
    commands.append({
        "id": "python_requirements",
        "argv": ["/opt/film-studio/.venv/bin/python", "-m", "pip", "install", "-r", "/opt/film-studio/requirements-dev.txt"],
        "effect": "install Film Studio Python dependencies into its own virtualenv",
    })
    return {"commands": commands, "manual": notes, "automatic_model_download": False}


def _check_item(item, roots):
    binaries = item.get("binaries") or []
    found_bins = {binary: which(binary) for binary in binaries}
    versions = {binary: command_version(binary) for binary in binaries if found_bins.get(binary)}
    files = []
    if item.get("markers"):
        files = discover_files(roots, item["markers"])
    present = False
    if binaries:
        present = all(found_bins.values())
        if item.get("min_version") and versions.get("python3"):
            present = present and version_ok(versions["python3"], item["min_version"])
    elif item.get("markers"):
        present = bool(files)
    return {
        "id": item["id"],
        "kind": item["kind"],
        "required": item["required"],
        "status": "present" if present else "missing",
        "binaries": found_bins,
        "versions": versions,
        "files": files[:10],
        "install": item["install"],
    }


def _search_roots(config):
    paths = config.get("paths") or {}
    candidates = [
        paths.get("model_root"),
        paths.get("comfyui_root"),
        paths.get("script_ai_root"),
        paths.get("workflow_dir"),
        os.environ.get("FILM_STUDIO_SEARCH_ROOT"),
        "/opt",
        "/data",
        str(Path.home()),
    ]
    return [Path(item) for item in candidates if item]
