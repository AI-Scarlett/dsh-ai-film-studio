"""Shared contracts for DSH AI Film Studio.

These types are the stable boundary between the gateway, GPU orchestrator,
adapters, and the DSH plugin. They do not start models or touch a real GPU.
"""

from .constants import (
    CONTENT_STATUSES,
    GPU_TASK_STATUSES,
    REVIEW_STATUSES,
    SHOT_STATUSES,
    SYSTEM_STATUSES,
)
from .errors import FilmError

__all__ = [
    "CONTENT_STATUSES",
    "FilmError",
    "GPU_TASK_STATUSES",
    "REVIEW_STATUSES",
    "SHOT_STATUSES",
    "SYSTEM_STATUSES",
]
