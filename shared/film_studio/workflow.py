from .constants import CONTENT_STATUSES
from .errors import FilmError


TRANSITIONS = {
    "draft": {"generating", "pending_review", "skipped", "approved"},
    "generating": {"pending_review", "draft", "failed"},
    "pending_review": {"approved", "draft", "rejected"},
    "approved": {"locked", "draft"},
    "locked": set(),
    "skipped": {"draft"},
    "rejected": {"draft"},
    "failed": {"draft", "generating"},
}


def assert_status(status):
    if status not in CONTENT_STATUSES and status not in {"rejected", "failed"}:
        raise FilmError("invalid_status", f"unknown content status: {status}", status_code=400)


def can_transition(current, target):
    assert_status(current)
    assert_status(target)
    return target in TRANSITIONS.get(current, set()) or current == target


def transition(current, target, *, reason=None, allow_skip=False):
    if current == target:
        return current
    if target == "skipped" and not allow_skip:
        raise FilmError("skip_not_recorded", "skipping a stage requires an explicit recorded reason", status_code=409)
    if target == "skipped" and not reason:
        raise FilmError("skip_reason_required", "a skipped stage must record why it was skipped", status_code=400)
    if not can_transition(current, target):
        raise FilmError(
            "illegal_transition",
            f"cannot move {current} to {target}",
            status_code=409,
            details={"current": current, "target": target},
        )
    return target


def assert_review_gate(status, *, action):
    if status != "approved" and status != "locked":
        raise FilmError(
            "review_required",
            f"{action} requires approved content; current status is {status}",
            status_code=409,
            details={"status": status, "action": action},
        )
