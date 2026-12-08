#!/usr/bin/env python3
"""Build an API-format H3 workflow from a successful ComfyUI run.

ComfyUI's "Save workflow" files use the UI graph (subgraphs, widgets), but
``POST /prompt`` needs the API graph. Rather than converting the UI graph, this
tool takes the API graph ComfyUI stored in ``/history`` for a successful run and
writes it out as a reusable template, optionally wiring a first frame.

Usage:

    python scripts/build_h3_workflow.py --mode fl2va \
        --output /home/admin1/film-studio/workflows/h3_fl2va.json

    python scripts/build_h3_workflow.py --mode ref2va \
        --output /home/admin1/film-studio/workflows/h3_ref2va.json

It prints the binding hints (prompt / seed / duration / reference nodes) to put
into ``config/film-studio.yaml`` under ``profiles.h3_fl2va.bindings``.
"""

import argparse
import json
import sys
import urllib.error
import urllib.request

MODES = {
    # MiniMax H3 image/first-last-frame to video (t2v when no frame is wired).
    "fl2va": "MiniMaxH3ImageToVideo",
    # MiniMax H3 reference-to-video (reference images condition the prompt).
    "ref2va": "MiniMaxH3ReferenceToVideo",
}

REFERENCE_NODE = "900"


def history(base_url):
    with urllib.request.urlopen(f"{base_url.rstrip('/')}/history?max_items=100", timeout=30) as response:
        return json.load(response)


def pick_prompt(entries, node_class):
    for prompt_id, entry in entries.items():
        item = entry.get("prompt")
        if not (isinstance(item, list) and len(item) == 5):
            continue
        graph = item[2]
        if isinstance(graph, dict) and any(node.get("class_type") == node_class for node in graph.values()):
            return prompt_id, graph
    return None, None


def h3_node(graph, node_class):
    for node_id, node in graph.items():
        if node.get("class_type") == node_class:
            return node_id, node
    raise SystemExit(f"no {node_class} node in this graph")


def wire_first_frame(graph, node_id):
    """Add a LoadImage node and connect it to ``first_frame``."""
    graph[REFERENCE_NODE] = {
        "class_type": "LoadImage",
        "inputs": {"image": "film-studio-first-frame.png"},
    }
    graph[node_id]["inputs"]["first_frame"] = [REFERENCE_NODE, 0]


def placeholder_references(graph):
    """Give every LoadImage a deterministic name the bindings will overwrite."""
    names = []
    for index, (node_id, node) in enumerate(graph.items(), start=1):
        if node.get("class_type") == "LoadImage":
            node["inputs"]["image"] = f"film-studio-reference-{index}.png"
            names.append(node_id)
    return names


def prune_unused_loadimages(graph, node):
    """Drop LoadImage nodes the H3 node does not reference.

    ComfyUI validates every node in the prompt, so a leftover LoadImage with a
    placeholder filename would reject the whole submission.
    """
    used = set()
    for value in (node.get("inputs") or {}).values():
        if isinstance(value, list) and len(value) == 2 and isinstance(value[0], str):
            used.add(value[0])
    for node_id in list(graph):
        if graph[node_id].get("class_type") == "LoadImage" and node_id not in used:
            del graph[node_id]


def set_megapixels(graph, value):
    for node in graph.values():
        if node.get("class_type") == "ResolutionSelector":
            node["inputs"]["megapixels"] = value
            return True
    return False


def binding_hints(graph, node_id, node, reference_nodes):
    inputs = node.get("inputs") or {}
    hints = {}

    prompt_source = inputs.get("prompt")
    if isinstance(prompt_source, list):
        hints["prompt"] = {"node_id": prompt_source[0], "field": "value"}
    else:
        hints["prompt"] = {"node_id": node_id, "field": "prompt"}

    for candidate_id, candidate in graph.items():
        if candidate.get("class_type") == "RandomNoise" and "seed" not in hints:
            hints["seed"] = {"node_id": candidate_id, "field": "noise_seed"}

    for candidate_id, candidate in graph.items():
        if candidate.get("class_type") != "ComfyMathExpression":
            continue
        source = (candidate.get("inputs") or {}).get("values.a")
        if isinstance(source, list) and graph.get(source[0], {}).get("class_type") == "PrimitiveFloat":
            hints["duration_seconds"] = {"node_id": source[0], "field": "value"}
            break

    for index, ref_id in enumerate(reference_nodes):
        key = "reference" if index == 0 else f"reference_{index + 1}"
        hints[key] = {"node_id": ref_id, "field": "image"}
    return hints


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--comfy-url", default="http://127.0.0.1:8188")
    parser.add_argument("--mode", required=True, choices=sorted(MODES))
    parser.add_argument("--output", required=True)
    parser.add_argument("--prompt-id", default=None, help="specific history entry to reuse")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--megapixels", type=float, default=None, help="override ResolutionSelector megapixels")
    args = parser.parse_args()

    node_class = MODES[args.mode]
    entries = history(args.comfy_url)
    if args.prompt_id:
        prompt_id = args.prompt_id
        graph = entries[prompt_id]["prompt"][2]
    else:
        prompt_id, graph = pick_prompt(entries, node_class)
    if graph is None:
        print(
            "no successful history entry found; run the workflow once in the ComfyUI UI, "
            "or pass --prompt-id",
            file=sys.stderr,
        )
        return 2

    node_id, node = h3_node(graph, node_class)
    if args.mode == "fl2va":
        wire_first_frame(graph, node_id)
    prune_unused_loadimages(graph, node)
    reference_nodes = placeholder_references(graph)
    if args.megapixels is not None and not set_megapixels(graph, args.megapixels):
        print("warning: no ResolutionSelector node; megapixels left unchanged", file=sys.stderr)

    hints = binding_hints(graph, node_id, node, reference_nodes)
    document = {
        "source_prompt_id": prompt_id,
        "mode": args.mode,
        "h3_node": {"node_id": node_id, "class_type": node_class},
        "bindings": hints,
    }
    print(json.dumps(document, ensure_ascii=False, indent=2))
    if not args.dry_run:
        with open(args.output, "w", encoding="utf-8") as handle:
            json.dump(graph, handle, ensure_ascii=False, indent=2)
        print(f"wrote {args.output}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
