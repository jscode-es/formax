"""
ForMax engine protocol (see shared/ai/engine-protocol.ts).

One JSON object per line. The real stdout file descriptor is reserved for the
protocol; anything libraries print (stdout or C-level) is redirected to stderr,
which the app writes to the model log.
"""
import base64
import json
import os
import sys
import threading
import time
import queue

GENERATION_STAGES = ("preprocess", "condition", "structure", "latent", "decode", "mesh", "texture", "done")

# Reserve the original stdout for protocol messages, send everything else to stderr.
_proto = os.fdopen(os.dup(1), "w", buffering=1, encoding="utf-8")
os.dup2(2, 1)
sys.stdout = sys.stderr
_lock = threading.Lock()


class Cancelled(Exception):
    pass


def send(msg: dict) -> None:
    with _lock:
        _proto.write(json.dumps(msg, separators=(",", ":")) + "\n")
        _proto.flush()


def log(message: str) -> None:
    send({"type": "log", "message": str(message)[:4000]})


def f32b64(array) -> str:
    """numpy-like (N,3) float array → base64 little-endian float32."""
    import numpy as np

    return base64.b64encode(np.ascontiguousarray(array, dtype="<f4").tobytes()).decode("ascii")


class Job:
    def __init__(self, request: dict):
        self.id = request["jobId"]
        self.request = request
        self.cancelled = threading.Event()

    def stage(self, stage: str, progress=None) -> None:
        if self.cancelled.is_set():
            raise Cancelled()
        assert stage in GENERATION_STAGES
        p = None if progress is None else max(0.0, min(1.0, float(progress)))
        send({"type": "stage", "jobId": self.id, "stage": stage, "progress": p})

    def reference(self, image) -> None:
        """Sends the image the model is built from (e.g. drawn from a prompt), so the app can keep it
        with the model and texture it later with the same look. `image` is a PIL image."""
        import io

        buf = io.BytesIO()
        image.convert("RGB").save(buf, format="PNG")
        send({"type": "image", "jobId": self.id, "role": "reference", "mime": "image/png", "data": base64.b64encode(buf.getvalue()).decode("ascii")})

    def points(self, source: str, positions, colors=None, resolution=None) -> None:
        if self.cancelled.is_set():
            raise Cancelled()
        msg = {"type": "points", "jobId": self.id, "source": source, "positions": f32b64(positions)}
        if colors is not None:
            msg["colors"] = f32b64(colors)
        if resolution:
            msg["resolution"] = int(resolution)
        send(msg)

    def check(self) -> None:
        if self.cancelled.is_set():
            raise Cancelled()

    def images(self):
        """Decoded PIL images, front view first."""
        from io import BytesIO
        from PIL import Image

        imgs = self.request.get("images", [])
        imgs = sorted(imgs, key=lambda i: 0 if i.get("view") == "front" else 1)
        return [Image.open(BytesIO(base64.b64decode(i["data"]))).convert("RGBA") for i in imgs]


def _reset_peak_vram() -> None:
    try:
        import torch

        if torch.cuda.is_available():
            torch.cuda.reset_peak_memory_stats()
    except Exception:  # noqa: BLE001 — engines without torch or CUDA report no memory
        pass


def _peak_vram_gb():
    """Peak memory PyTorch allocated on any GPU during the job (GB), or None without CUDA."""
    try:
        import torch

        if not torch.cuda.is_available():
            return None
        peak = max(torch.cuda.max_memory_allocated(i) for i in range(torch.cuda.device_count()))
        return round(peak / 1024**3, 2)
    except Exception:  # noqa: BLE001
        return None


def serve(generate) -> None:
    """Main loop: `generate(job) -> bytes (GLB)`. Requests run one at a time; cancel is read concurrently."""
    jobs: "queue.Queue[Job]" = queue.Queue()
    active: dict = {}

    def reader():
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except json.JSONDecodeError:
                continue
            if msg.get("type") == "generate":
                job = Job(msg)
                active[job.id] = job
                jobs.put(job)
            elif msg.get("type") == "cancel":
                job = active.get(msg.get("jobId"))
                if job:
                    job.cancelled.set()
        os._exit(0)  # app closed stdin: exit

    threading.Thread(target=reader, daemon=True).start()
    send({"type": "ready"})
    while True:
        job = jobs.get()
        try:
            job.check()
            started = time.time()
            _reset_peak_vram()
            glb = generate(job)
            job.check()
            # Time and peak GPU memory of the job (AI › Compare settings, B19.0.3); never blocks the result.
            send({"type": "stats", "jobId": job.id, "seconds": round(time.time() - started, 2), "peakVramGb": _peak_vram_gb()})
            send({"type": "stage", "jobId": job.id, "stage": "done", "progress": None})
            send({"type": "result", "jobId": job.id, "glb": base64.b64encode(glb).decode("ascii")})
        except Cancelled:
            send({"type": "error", "jobId": job.id, "message": "cancelled"})
        except Exception as exc:  # noqa: BLE001 — report every failure to the app
            import traceback

            traceback.print_exc()
            send({"type": "error", "jobId": job.id, "message": f"{type(exc).__name__}: {exc}"[:4000]})
        finally:
            active.pop(job.id, None)
            try:
                import torch

                torch.cuda.empty_cache()
            except Exception:  # noqa: BLE001
                pass
