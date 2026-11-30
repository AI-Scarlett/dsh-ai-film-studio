"""NVML-backed GPU status with a test double.

The orchestrator must not invent VRAM numbers. When NVML is unavailable the
monitor reports unavailable and callers fail closed for GPU admission.
"""

from datetime import datetime, timezone


class GpuUnavailable(Exception):
    pass


class NvmlMonitor:
    def __init__(self, gpu_index=0, nvml=None):
        self.gpu_index = gpu_index
        self._nvml = nvml
        self._handle = None
        self.backend = "unavailable"

    def connect(self):
        nvml = self._nvml
        if nvml is None:
            try:
                import pynvml as nvml
            except ImportError as exc:
                raise GpuUnavailable("pynvml is not installed") from exc
            self._nvml = nvml
        nvml.nvmlInit()
        self._handle = nvml.nvmlDeviceGetHandleByIndex(self.gpu_index)
        self.backend = "nvml"
        return self

    def status(self):
        if self._handle is None:
            self.connect()
        nvml = self._nvml
        memory = nvml.nvmlDeviceGetMemoryInfo(self._handle)
        utilization = nvml.nvmlDeviceGetUtilizationRates(self._handle)
        temperature = nvml.nvmlDeviceGetTemperature(self._handle, nvml.NVML_TEMPERATURE_GPU)
        processes = []
        for reader in (
            getattr(nvml, "nvmlDeviceGetComputeRunningProcesses", None),
            getattr(nvml, "nvmlDeviceGetGraphicsRunningProcesses", None),
        ):
            if reader is None:
                continue
            for proc in reader(self._handle) or []:
                used = getattr(proc, "usedGpuMemory", 0) or 0
                processes.append({
                    "pid": int(proc.pid),
                    "used_mb": int(used // 1024 // 1024),
                    "kind": reader.__name__,
                })
        name = nvml.nvmlDeviceGetName(self._handle)
        if isinstance(name, bytes):
            name = name.decode("utf-8", "replace")
        return {
            "available": True,
            "backend": self.backend,
            "index": self.gpu_index,
            "name": name,
            "total_mb": int(memory.total // 1024 // 1024),
            "used_mb": int(memory.used // 1024 // 1024),
            "free_mb": int(memory.free // 1024 // 1024),
            "gpu_utilization": int(utilization.gpu),
            "temperature": int(temperature),
            "processes": processes,
            "sampled_at": datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        }


class FakeGpuMonitor:
    """Deterministic monitor for local tests and dry runs."""

    def __init__(self, snapshot=None):
        self.snapshot = {
            "available": True,
            "backend": "fake",
            "index": 0,
            "name": "Fake RTX 5060 Ti",
            "total_mb": 16384,
            "used_mb": 512,
            "free_mb": 15872,
            "gpu_utilization": 0,
            "temperature": 42,
            "processes": [],
        }
        if snapshot:
            self.snapshot.update(snapshot)
        self.backend = self.snapshot["backend"]

    def connect(self):
        return self

    def status(self):
        return dict(self.snapshot, processes=list(self.snapshot.get("processes") or []))

    def set_status(self, **changes):
        self.snapshot.update(changes)
