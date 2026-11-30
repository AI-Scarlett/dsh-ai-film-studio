"""Map a shot onto a copied H3 workflow.

The production workflow JSON is loaded from the inventoried path. This module
patches only declared input nodes and writes the submitted copy beside the job.
"""

import json
from pathlib import Path

from film_studio.errors import FilmError


REQUIRED_BINDINGS = ("prompt",)


def load_workflow(path):
    file_path = Path(path)
    if not file_path.is_file():
        raise FilmError("workflow_missing", "H3 workflow JSON has not been inventoried", status_code=409, details={"path": str(file_path)})
    try:
        workflow = json.loads(file_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise FilmError("workflow_invalid", "workflow JSON cannot be parsed", status_code=500) from exc
    if not isinstance(workflow, dict) or not workflow:
        raise FilmError("workflow_invalid", "workflow JSON must be a non-empty object", status_code=500)
    return workflow


def apply_bindings(workflow, bindings, values):
    if not isinstance(bindings, dict):
        raise FilmError("bindings_missing", "workflow bindings are not configured", status_code=409)
    for key in REQUIRED_BINDINGS:
        if key not in bindings:
            raise FilmError("bindings_missing", f"workflow binding for {key} is not configured", status_code=409)
    patched = json.loads(json.dumps(workflow))
    for key, binding in bindings.items():
        if key not in values or values[key] is None:
            continue
        node_id = str(binding.get("node_id"))
        field = binding.get("field")
        node = patched.get(node_id)
        if not isinstance(node, dict) or "inputs" not in node or field not in node["inputs"]:
            raise FilmError(
                "binding_target_missing",
                f"binding {key} does not match a workflow input",
                status_code=409,
                details={"node_id": node_id, "field": field},
            )
        node["inputs"][field] = values[key]
    return patched


def output_files(history, prompt_id):
    entry = (history or {}).get(prompt_id) or {}
    outputs = entry.get("outputs") or {}
    files = []
    for node_id, node_output in outputs.items():
        if not isinstance(node_output, dict):
            continue
        for key in ("videos", "gifs", "images"):
            for item in node_output.get(key) or []:
                if isinstance(item, dict) and item.get("filename"):
                    files.append({
                        "node_id": node_id,
                        "kind": key,
                        "filename": item.get("filename"),
                        "subfolder": item.get("subfolder") or "",
                        "type": item.get("type") or "output",
                    })
    status = (entry.get("status") or {}).get("status_str")
    return {"status": status, "files": files, "completed": status in {"success", "completed"} or bool(files)}
