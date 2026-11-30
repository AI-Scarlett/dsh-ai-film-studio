"""AI director permission gate from section 2.3 of the plan."""

from film_studio.errors import FilmError


ACTIONS = {
    "analyze_report": {"auto": True, "effect": "read"},
    "generate_outline": {"auto": True, "effect": "draft"},
    "update_screenplay": {"auto": True, "effect": "new_version"},
    "create_storyboard": {"auto": True, "effect": "draft"},
    "check_continuity": {"auto": True, "effect": "read"},
    "render_shot": {"auto": False, "effect": "gpu_task", "requires": "project_permission"},
    "overwrite_approved_screenplay": {"auto": False, "effect": "overwrite", "requires": "user_confirmation"},
    "delete_asset": {"auto": False, "effect": "delete", "requires": "user_confirmation"},
    "modify_comfyui_workflow": {"auto": False, "effect": "mutate_workflow", "requires": "user_confirmation"},
    "update_model_or_nodes": {"auto": False, "effect": "forbidden"},
}


def authorize(action, *, actor, confirmed=False, project_permission=False):
    spec = ACTIONS.get(action)
    if spec is None:
        raise FilmError("unknown_action", "action is not in the AI director allowlist", status_code=403)
    if spec["effect"] == "forbidden":
        raise FilmError("forbidden", "updating models or nodes is forbidden", status_code=403)
    if spec.get("requires") == "user_confirmation" and not confirmed:
        raise FilmError("confirmation_required", f"{action} requires explicit user confirmation", status_code=409)
    if spec.get("requires") == "project_permission" and not (project_permission or actor == "user"):
        raise FilmError("permission_required", f"{action} requires project permission", status_code=403)
    return {"action": action, "actor": actor, "allowed": True, "effect": spec["effect"]}
