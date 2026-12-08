"""Gateway authentication.

The token may live in an environment variable or in the file named by
``<VAR>_FILE``, which is what the systemd units use. Local development can
opt into ``FILM_STUDIO_ALLOW_INSECURE_LOCAL=1``; that switch must never be set
on a machine reachable from the LAN.
"""

import os

from film_studio.auth import check_bearer

DEFAULT_TOKEN_ENV = "FILM_STUDIO_API_TOKEN"


def check_token(headers, config):
    env_name = config["service"].get("api_token_env") or DEFAULT_TOKEN_ENV
    return check_bearer(headers, token_env=env_name, environ=os.environ)
