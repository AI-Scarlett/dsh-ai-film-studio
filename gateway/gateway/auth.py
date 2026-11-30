import os

from film_studio.errors import FilmError


def check_token(headers, config):
    expected = os.environ.get(config["service"].get("api_token_env") or "FILM_STUDIO_API_TOKEN")
    if not expected:
        if os.environ.get("FILM_STUDIO_ALLOW_INSECURE_LOCAL") == "1":
            return {"mode": "insecure_local"}
        raise FilmError("auth_unconfigured", "API token is not configured", status_code=503)
    provided = headers.get("authorization") or headers.get("Authorization") or ""
    if provided != f"Bearer {expected}":
        raise FilmError("unauthorized", "bearer token is required", status_code=401)
    return {"mode": "bearer"}
