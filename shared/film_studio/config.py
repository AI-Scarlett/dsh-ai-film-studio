from copy import deepcopy
from pathlib import Path

import yaml


DEFAULT_CONFIG = {
    "service": {
        # Bind address used by the systemd unit. Keep 127.0.0.1 unless a
        # reviewed LAN deployment with a token (and TLS or an SSH tunnel) exists.
        "host": "127.0.0.1",
        "bind_host": "127.0.0.1",
        # The address clients (the DSH plugin) use. Informational only.
        "public_url": None,
        "gateway_port": 8780,
        "api_token_env": "FILM_STUDIO_API_TOKEN",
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
        "max_upload_mb": 2048,
    },
    "creative_model": {
        "provider": "pending",
        "model": None,
        "base_url": None,
        "api_key_env": "FILM_STUDIO_CREATIVE_API_KEY",
        "local_fallback": "ollama",
    },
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
