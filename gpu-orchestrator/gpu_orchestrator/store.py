"""Small durable task journal.

PostgreSQL is the production store. This JSON journal keeps the scheduler
usable before the Ubuntu database exists and is the unit-test store.
"""

import json
from pathlib import Path


class JsonTaskStore:
    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)

    def save(self, scheduler):
        document = {
            "tasks": scheduler.tasks,
            "events": scheduler.events[-500:],
            "maintenance": scheduler.maintenance,
            "maintenance_reason": scheduler.maintenance_reason,
            "system_status": scheduler.system_status,
            "recovery_reason": scheduler.recovery_reason,
            "lock_holder": scheduler.lock_holder,
        }
        temporary = self.path.with_suffix(self.path.suffix + ".tmp")
        temporary.write_text(json.dumps(document, ensure_ascii=False, indent=2), encoding="utf-8")
        temporary.replace(self.path)

    def load(self, scheduler):
        if not self.path.exists():
            return False
        document = json.loads(self.path.read_text(encoding="utf-8"))
        scheduler.tasks = document.get("tasks") or {}
        scheduler.events = document.get("events") or []
        scheduler.maintenance = bool(document.get("maintenance"))
        scheduler.maintenance_reason = document.get("maintenance_reason")
        scheduler.system_status = document.get("system_status") or "idle"
        scheduler.recovery_reason = document.get("recovery_reason")
        scheduler.lock_holder = document.get("lock_holder")
        return True
