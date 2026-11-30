import re


_SECRET = re.compile(r"(?i)(api[_-]?key|token|authorization|password|secret)\s*[:=]\s*\S+")


def redact(value):
    if isinstance(value, dict):
        return {key: "[redacted]" if _sensitive_key(key) else redact(item) for key, item in value.items()}
    if isinstance(value, list):
        return [redact(item) for item in value]
    if isinstance(value, str):
        return _SECRET.sub(r"\1=[redacted]", value)
    return value


def _sensitive_key(key):
    lowered = str(key).lower()
    return any(part in lowered for part in ("token", "secret", "password", "api_key", "authorization", "credential"))
