"""Bearer-token helpers shared by every Film Studio service.

A token is read from an environment variable, or from the file named by
``<VAR>_FILE`` (the systemd ``EnvironmentFile`` style used by the deploy
units). Comparisons are constant time. A missing token is a hard failure
unless insecure local mode is explicitly enabled, so a service that is
accidentally exposed to the LAN fails closed instead of open.
"""

import hmac
import os
from pathlib import Path

from .errors import FilmError

INSECURE_LOCAL_ENV = "FILM_STUDIO_ALLOW_INSECURE_LOCAL"

_LOCAL_HOSTS = {"127.0.0.1", "::1", "localhost"}


def resolve_secret(env_name, environ=None):
    """Return the configured secret, preferring the variable over its file."""
    environ = os.environ if environ is None else environ
    if not env_name:
        return None
    value = (environ.get(env_name) or "").strip()
    if value:
        return value
    path = (environ.get(f"{env_name}_FILE") or "").strip()
    if not path:
        return None
    try:
        text = Path(path).read_text(encoding="utf-8").strip()
    except OSError as exc:
        raise FilmError(
            "auth_unreadable",
            f"token file is not readable: {exc}",
            status_code=503,
        ) from exc
    return text or None


def insecure_local_allowed(environ=None):
    environ = os.environ if environ is None else environ
    return environ.get(INSECURE_LOCAL_ENV) == "1"


def is_local_host(host):
    return (host or "").strip().lower() in _LOCAL_HOSTS


def _header(headers, name):
    if headers is None:
        return ""
    value = headers.get(name)
    if value:
        return value
    lowered = name.lower()
    for key, candidate in dict(headers).items():
        if str(key).lower() == lowered:
            return candidate or ""
    return ""


def check_bearer(headers, *, token_env, environ=None, allow_insecure=None):
    """Validate ``Authorization: Bearer <token>``.

    ``allow_insecure`` defaults to the ``FILM_STUDIO_ALLOW_INSECURE_LOCAL``
    environment switch. When it is not enabled and no token is configured the
    request fails with ``auth_unconfigured`` (503).
    """
    environ = os.environ if environ is None else environ
    expected = resolve_secret(token_env, environ)
    insecure = insecure_local_allowed(environ) if allow_insecure is None else bool(allow_insecure)
    if not expected:
        if insecure:
            return {"mode": "insecure_local"}
        raise FilmError(
            "auth_unconfigured",
            f"{token_env} is not configured; refusing unauthenticated access",
            status_code=503,
        )
    provided = str(_header(headers, "authorization") or "").strip()
    scheme, _, credential = provided.partition(" ")
    if not hmac.compare_digest(scheme.lower(), "bearer") or not hmac.compare_digest(
        credential.strip(), expected
    ):
        raise FilmError("unauthorized", "a valid bearer token is required", status_code=401)
    return {"mode": "bearer"}
