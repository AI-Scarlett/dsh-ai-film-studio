"""GPU admission rules from the deployment plan.

Peak VRAM stays null until a real benchmark writes it. A null profile cannot
be admitted as if a guessed budget were trusted.
"""

from film_studio.errors import FilmError


def profile_peak(config, profile_name):
    profiles = config.get("profiles") or {}
    profile = profiles.get(profile_name)
    if not profile:
        raise FilmError("unknown_profile", f"unknown GPU profile: {profile_name}", status_code=400)
    if profile.get("enabled") is False:
        raise FilmError("profile_disabled", f"GPU profile is disabled: {profile_name}", status_code=409)
    return profile.get("estimated_peak_mb"), profile


def admit(config, *, profile_name, gpu_status, lock_holder=None, comfy_busy=False, maintenance=False):
    if maintenance:
        raise FilmError("maintenance", "GPU scheduler is in maintenance mode", status_code=409)
    if lock_holder:
        raise FilmError("gpu_locked", "GPU lock is already held", status_code=409, details={"holder": lock_holder})
    if comfy_busy:
        raise FilmError("comfyui_busy", "ComfyUI still has running or queued work", status_code=409)
    if not gpu_status or not gpu_status.get("available"):
        raise FilmError("gpu_unavailable", "NVML GPU status is unavailable; refusing GPU task", status_code=503)
    temperature_limit = int((config.get("gpu") or {}).get("temperature_limit_celsius") or 83)
    if gpu_status.get("temperature") is not None and int(gpu_status["temperature"]) >= temperature_limit:
        raise FilmError("gpu_temperature", "GPU temperature is at or above the configured limit", status_code=409)
    peak, profile = profile_peak(config, profile_name)
    if peak is None:
        raise FilmError(
            "peak_unmeasured",
            "estimated_peak_mb is null; run the benchmark before admitting this profile",
            status_code=409,
            details={"profile": profile_name},
        )
    reserve = int((config.get("gpu") or {}).get("safety_reserve_mb") or 2048)
    free_mb = int(gpu_status.get("free_mb") or 0)
    required = int(peak) + reserve
    if free_mb < required:
        raise FilmError(
            "insufficient_vram",
            "free VRAM is below measured peak plus safety reserve",
            status_code=409,
            details={"free_mb": free_mb, "required_mb": required, "peak_mb": int(peak), "reserve_mb": reserve},
        )
    return {"admitted": True, "profile": profile_name, "required_mb": required, "free_mb": free_mb, "profile_config": profile}
