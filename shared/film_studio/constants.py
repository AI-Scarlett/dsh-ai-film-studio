CONTENT_STATUSES = (
    "draft",
    "generating",
    "pending_review",
    "approved",
    "locked",
    "skipped",
)

REVIEW_STATUSES = ("pending", "approved", "rejected", "needs_review")

SHOT_STATUSES = (
    "draft",
    "queued",
    "preparing",
    "running",
    "collecting",
    "releasing",
    "completed",
    "failed",
    "cancelled",
    "blocked",
    "recovery_required",
    "pending_review",
    "approved",
    "locked",
)

GPU_TASK_STATUSES = (
    "queued",
    "preparing",
    "running",
    "collecting",
    "releasing",
    "completed",
    "failed",
    "cancelled",
    "blocked",
    "recovery_required",
)

SYSTEM_STATUSES = (
    "idle",
    "queued",
    "starting",
    "running",
    "unloading",
    "maintenance",
    "recovery_required",
    "error",
)

GPU_ENGINES = ("qwen3_vl", "comfyui", "cpu")
H3_WORKFLOWS = ("h3_fl2va", "h3_ref2va")
CONFIDENCE_VALUES = ("high", "medium", "low", "unknown")
UNKNOWN_MARKERS = ("unknown", "pending_confirmation", "needs_review")

# Priority only reorders tasks that have not started.
PRIORITY_EMERGENCY = 10
PRIORITY_FORMAL_SHOT = 8
PRIORITY_ANALYSIS = 6
PRIORITY_NORMAL_RENDER = 5
PRIORITY_BATCH = 3
PRIORITY_MAINTENANCE = 1
