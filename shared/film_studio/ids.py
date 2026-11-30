import hashlib
import re
import uuid


_SAFE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,80}$")


def new_id(prefix):
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


def require_id(value, field="id"):
    if not isinstance(value, str) or not _SAFE.match(value):
        raise ValueError(f"{field} must be a short safe identifier")
    return value


def file_sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def stable_key(*parts):
    raw = "\n".join("" if part is None else str(part) for part in parts)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()
