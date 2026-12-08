from copy import deepcopy
from pathlib import Path

import yaml


DEFAULT_CONFIG = {
    "service": {
        # Bind address used by the systemd units. Keep 127.0.0.1 unless a
        # reviewed LAN deployment with a token (and TLS or an SSH tunnel) exists.
        "host": "127.0.0.1",
        "bind_host": "127.0.0.1",
        # The address clients (the DSH plugin) use. Informational only.
        "public_url": None,
        "gateway_port": 8780,
        "orchestrator_port": 8765,
        "comfy_adapter_port": 8782,
        "cpu_worker_port": 8783,
        "api_token_env": "FILM_STUDIO_API_TOKEN",
        "orchestrator_token_env": "FILM_STUDIO_ORCHESTRATOR_TOKEN",
        "script_ai_token_env": "FILM_STUDIO_SCRIPT_AI_TOKEN",
        "request_timeout_seconds": 30,
    },
    "paths": {
        "install_root": "/opt/film-studio",
        "data_root": "/data/film-studio",
        "projects_root": "/data/film-studio/projects",
        "temp_root": "/data/film-studio/temp",
        "backup_root": "/data/film-studio/backups",
        "log_root": "/opt/film-studio/logs",
        "ingest_root": "/data/film-studio/ingest",
        "max_upload_mb": 8192,
        "script_ai_root": None,
        "script_ai_python": None,
        "script_ai_command": [],
        "comfyui_root": None,
        "workflow_dir": "/opt/film-studio/workflows",
        "model_root": None,
        # Optional remote->local path rewriting when media lives on a share.
        "path_map": {},
    },
    "gpu": {
        "index": 0,
        "total_vram_mb": 16384,
        "safety_reserve_mb": 2048,
        "max_concurrent_tasks": 1,
        "sample_interval_seconds": 2,
        "temperature_limit_celsius": 83,
        "switch_min_free_mb": 12288,
        "allow_kill_unknown_processes": False,
        # Grace period for VRAM to come back after the other family unloads.
        "post_prepare_wait_seconds": 10,
        "post_release_wait_seconds": 15,
        # Long-lived GPU services this orchestrator does not own (an operator
        # run ComfyUI, for example). Matched by pid or /proc cmdline substring.
        "allowed_gpu_processes": [],
    },
    "scheduler": {
        "heartbeat_interval_seconds": 5,
        "heartbeat_timeout_seconds": 30,
        "model_unload_timeout_seconds": 120,
        "task_retry_limit": 1,
        "allow_preemption": False,
        "tick_interval_seconds": 2,
    },
    "queue": {
        "redis_url": "redis://127.0.0.1:6379/2",
        "default_priority": 5,
    },
    "database": {
        "url": "postgresql+psycopg://film_studio@127.0.0.1:5432/film_studio",
    },
    # How the gateway reaches the GPU scheduler. "local" is the in-memory stub
    # used by tests; "http" calls the real orchestrator over the network.
    "orchestrator": {
        "mode": "local",
        "url": "http://127.0.0.1:8765",
        "timeout_seconds": 30,
    },
    "comfyui": {
        "base_url": "http://127.0.0.1:8188",
        "websocket_url": "ws://127.0.0.1:8188/ws",
        # LoadImage resolves names inside this directory; reference assets are
        # copied here before submission.
        "input_dir": None,
        "api_token_env": None,
        "timeout_seconds": 30,
        "managed_submission_only": True,
        "wait_for_queue_empty": True,
        "unload_before_qwen": True,
        "interrupt_on_cancel": False,
        "client_id": "dsh-ai-film-studio",
    },
    "script_ai": {
        "model_family": "Qwen3-VL",
        "model_name": "Qwen3-VL-4B",
        "model_size": "4B",
        "backend": "pending_inventory",
        "precision": "pending_inventory",
        # Script AI is launched as a worker process on the machine that owns
        # the GPU. The orchestrator lives on that machine too, so a remote
        # gateway never launches the model itself.
        "execution_mode": "subprocess",
        "gpu_required": True,
        "worker_exit_after_task": True,
        "startup_timeout_seconds": 120,
        "task_timeout_seconds": 7200,
    },
    "profiles": {
        "qwen3_vl_4b": {
            "estimated_peak_mb": None,
            "max_video_frames": 8,
            "sample_fps": 1.0,
            "max_new_tokens": 1024,
            "enabled": True,
        },
        "h3_fl2va": {"estimated_peak_mb": None, "enabled": True, "workflow_file": None, "bindings": None, "command": []},
        "h3_ref2va": {"estimated_peak_mb": None, "enabled": True, "workflow_file": None, "bindings": None, "command": []},
        "comfyui_image": {"estimated_peak_mb": None, "enabled": False},
    },
    "creative_model": {
        "provider": "pending",
        "model": None,
        "base_url": None,
        "api_key_env": "FILM_STUDIO_CREATIVE_API_KEY",
        "local_fallback": "ollama",
    },
    "ffmpeg": {"binary": "ffmpeg", "ffprobe": "ffprobe"},
}


def deep_merge(base, override):
    merged = deepcopy(base)
    for key, value in (override or {}).items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = deep_merge(merged[key], value)
        else:
            merged[key] = value
    return merged


def load_config(path=None, overrides=None):
    loaded = {}
    if path:
        text = Path(path).read_text(encoding="utf-8")
        loaded = yaml.safe_load(text) or {}
        if not isinstance(loaded, dict):
            raise ValueError("config root must be a mapping")
    return deep_merge(deep_merge(DEFAULT_CONFIG, loaded), overrides or {})
