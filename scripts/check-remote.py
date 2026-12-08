#!/usr/bin/env python3
"""Check a Film Studio gateway from the client machine.

Run this on the DSH machine (for example the Windows box) before blaming the
plugin. It walks the same path the plugin takes and turns each failure into a
concrete fix: bind address, firewall, token, or orchestrator mode.

    python scripts/check-remote.py --base-url http://192.168.1.50:8780

The token is read from ``--token-env`` (default FILM_STUDIO_API_TOKEN) or from
``<VAR>_FILE``. Nothing is written anywhere.
"""

import argparse
import json
import os
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "shared"))

from film_studio.auth import resolve_secret  # noqa: E402


def request(url, token=None, timeout=10):
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, headers=headers)
    started = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            body = response.read().decode("utf-8", errors="replace")
            status = response.status
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        status = exc.code
    except Exception as exc:  # noqa: BLE001 - every network error is reported the same way
        return {"ok": False, "status": None, "error": str(exc), "ms": round((time.monotonic() - started) * 1000)}
    try:
        payload = json.loads(body) if body else {}
    except json.JSONDecodeError:
        payload = {"raw": body[:500]}
    return {
        "ok": 200 <= status < 300,
        "status": status,
        "payload": payload,
        "ms": round((time.monotonic() - started) * 1000),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default=os.environ.get("FILM_STUDIO_GATEWAY_URL", "http://127.0.0.1:8780"))
    parser.add_argument("--token-env", default="FILM_STUDIO_API_TOKEN")
    parser.add_argument("--timeout", type=float, default=10)
    parser.add_argument("--insecure", action="store_true", help="skip TLS verification (self-signed test certificates only)")
    args = parser.parse_args()

    if args.insecure:
        ssl._create_default_https_context = ssl._create_unverified_context

    base = args.base_url.rstrip("/")
    parsed = urllib.parse.urlsplit(base)
    token = resolve_secret(args.token_env)
    loops = []
    problems = []

    print(f"gateway   : {base}")
    print(f"host      : {parsed.hostname}:{parsed.port or (443 if parsed.scheme == 'https' else 80)}")
    print(f"scheme    : {parsed.scheme}")
    print(f"token     : {'configured via ' + args.token_env if token else 'MISSING'}")
    if parsed.scheme == "http" and parsed.hostname not in {"127.0.0.1", "localhost", "::1"}:
        print("transport : plain HTTP over the LAN; use an SSH tunnel or TLS unless the network is fully trusted")
    print("")

    health = request(f"{base}/health", timeout=args.timeout)
    loops.append(("health", health))
    if health["ok"]:
        print(f"[ok]   /health              {health['ms']} ms  {health['payload']}")
    else:
        print(f"[fail] /health              {health.get('error') or health.get('status')}")
        problems.append(
            "无法建立连接：确认网关监听 0.0.0.0、端口 8780 未被防火墙拦截、地址写的是 Ubuntu 机器 IP。"
            "（ss -lntp | grep 8780 / sudo ufw status）"
        )

    if health["ok"]:
        projects = request(f"{base}/api/projects", token=token, timeout=args.timeout)
        loops.append(("auth", projects))
        if projects["ok"]:
            count = len(projects["payload"].get("projects") or [])
            print(f"[ok]   /api/projects        {projects['ms']} ms  projects={count}")
        elif projects["status"] == 401:
            print("[fail] /api/projects        401 unauthorized")
            problems.append("令牌不一致：客户端和服务器的 FILM_STUDIO_API_TOKEN 必须是同一个值。")
        elif projects["status"] == 503:
            code = (projects["payload"].get("error") or {}).get("code")
            print(f"[fail] /api/projects        503 {code}")
            if code == "auth_unconfigured":
                problems.append("服务器没有设置 FILM_STUDIO_API_TOKEN（或 FILM_STUDIO_API_TOKEN_FILE），服务在拒绝所有请求。")
            else:
                problems.append("网关返回 503，请查看 film-gateway.service 日志。")
        else:
            print(f"[fail] /api/projects        {projects['status']} {projects['payload']}")
            problems.append("网关返回了非预期状态，查看 journalctl -u film-gateway -n 100。")

        gpu = request(f"{base}/api/gpu/status", token=token, timeout=args.timeout)
        loops.append(("gpu", gpu))
        if gpu["ok"]:
            mode = (gpu["payload"] or {}).get("mode") or "orchestrator"
            status = (gpu["payload"] or {}).get("system_status")
            print(f"[ok]   /api/gpu/status      {gpu['ms']} ms  system_status={status} mode={mode}")
            if mode == "gateway_local_stub":
                problems.append(
                    "网关仍在使用内存占位调度器（orchestrator.mode: local），任务永远不会真正执行。"
                    "把 orchestrator.mode 改成 http，并确认 GPU Orchestrator 正在 8765 端口运行。"
                )
            elif gpu["payload"].get("gpu", {}).get("available") is False:
                problems.append("编排器连不上 GPU：检查 nvidia-smi、NVIDIA 驱动和 FILM_STUDIO_FAKE_GPU。")
        else:
            code = (gpu["payload"].get("error") or {}).get("code")
            print(f"[fail] /api/gpu/status      {gpu['status']} {code}")
            if code in {"orchestrator_unreachable", "orchestrator_token_missing"}:
                problems.append(
                    "网关到编排器不通：确认 gpu-orchestrator 在 127.0.0.1:8765 运行，"
                    "且 FILM_STUDIO_ORCHESTRATOR_TOKEN 两端一致。"
                )

    print("")
    if problems:
        print("需要处理：")
        for index, item in enumerate(problems, start=1):
            print(f"  {index}. {item}")
        return 2
    print("全部检查通过。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
