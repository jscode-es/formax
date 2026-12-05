"""
ForMax managed engine for Hunyuan3D-2 Paint (texture an existing mesh).
Runs inside the model's venv with cwd = Hunyuan3D-2 source dir; weights resolve
from $HY3DGEN_MODELS (prefetched by the app).

Input: task "texture" with the mesh as GLB + one reference image.
Output: the same mesh with UVs and a baked texture, as GLB.
Progress: the paint pipeline has no hook of its own, so the engine wraps its phases and the
multiview diffusion's denoising steps, and reports one "texture" stage whose fraction moves
through fixed bands: preparing (delight, UVs) 0–10 %, view renders 10–15 %, multiview
diffusion 15–85 % (real steps), baking and inpainting 85–100 %.
"""
import argparse
import base64
import inspect
from io import BytesIO

from formax_protocol import log, serve

parser = argparse.ArgumentParser()
parser.add_argument("--model_path", default="tencent/Hunyuan3D-2")
parser.add_argument("--subfolder", default="hunyuan3d-paint-v2-0-turbo")
args = parser.parse_args()

import torch  # noqa: E402
import trimesh  # noqa: E402
from hy3dgen.rembg import BackgroundRemover  # noqa: E402
from hy3dgen.texgen import Hunyuan3DPaintPipeline  # noqa: E402

log(f"Loading {args.model_path} ({args.subfolder})")
_kwargs = {}
if "subfolder" in inspect.signature(Hunyuan3DPaintPipeline.from_pretrained).parameters:
    _kwargs["subfolder"] = args.subfolder
else:
    log("Paint pipeline has no subfolder option: using its default model")
pipeline = Hunyuan3DPaintPipeline.from_pretrained(args.model_path, **_kwargs)
rembg = BackgroundRemover()

# Where progress goes while a job runs (set per job).
_report = None


def _mark(fraction):
    if _report is not None:
        _report(fraction)


def _wrap_phase(fn, start):
    """Calls `fn`, reporting `start` first: a milestone of the paint pipeline."""
    def wrapped(*a, **kw):
        _mark(start)
        return fn(*a, **kw)
    return wrapped


class _PhaseProxy:
    """Callable model (e.g. the delight model) that reports a milestone and keeps its attributes."""

    def __init__(self, model, start):
        self._model = model
        self._start = start

    def __getattr__(self, name):
        return getattr(self._model, name)

    def __call__(self, *a, **kw):
        _mark(self._start)
        return self._model(*a, **kw)


class _StepProgress:
    """Proxy of the multiview diffusion pipeline that reports each denoising step (15–85 %)."""

    def __init__(self, pipe):
        self._pipe = pipe
        self._hook = True

    def __getattr__(self, name):
        return getattr(self._pipe, name)

    def __call__(self, *a, **kw):
        if not self._hook:
            return self._pipe(*a, **kw)

        def on_step(p, step, _t, callback_kwargs):
            total = getattr(p, "_num_timesteps", None) or kw.get("num_inference_steps") or 30
            _mark(0.15 + 0.70 * min(1.0, (step + 1) / total))
            return callback_kwargs

        try:
            return self._pipe(*a, callback_on_step_end=on_step, **kw)
        except TypeError as exc:  # a version without step callbacks: keep the phases only
            if "callback" not in str(exc):
                raise
            log(f"Paint diffusion has no step callback: {exc}")
            self._hook = False
            return self._pipe(*a, **kw)


try:
    import hy3dgen.texgen.pipelines as _pipelines_module

    _pipelines_module.mesh_uv_wrap = _wrap_phase(_pipelines_module.mesh_uv_wrap, 0.05)
    pipeline.models["delight_model"] = _PhaseProxy(pipeline.models["delight_model"], 0.02)
    pipeline.render_normal_multiview = _wrap_phase(pipeline.render_normal_multiview, 0.10)
    pipeline.bake_from_multiview = _wrap_phase(pipeline.bake_from_multiview, 0.85)
    pipeline.texture_inpaint = _wrap_phase(pipeline.texture_inpaint, 0.95)
    _mv = pipeline.models["multiview_model"]
    _mv.pipeline = _StepProgress(_mv.pipeline)
except Exception as exc:  # noqa: BLE001 — progress is a nicety: texturing works without it
    log(f"Paint progress unavailable: {exc}")


def load_mesh(b64: str) -> trimesh.Trimesh:
    loaded = trimesh.load(BytesIO(base64.b64decode(b64)), file_type="glb", force="mesh", process=False)
    if not isinstance(loaded, trimesh.Trimesh) or len(loaded.faces) == 0:
        raise ValueError("The mesh to texture is empty")
    return loaded


def generate(job):
    req = job.request
    if req.get("task") != "texture":
        raise ValueError("This engine only textures existing meshes")
    images = job.images()
    if not images:
        raise ValueError("A reference image is needed")

    job.stage("preprocess", None)
    mesh = load_mesh(req["mesh"])
    image = images[0]
    # Remove the background of opaque photos (the painter expects an isolated object).
    if image.getextrema()[3][0] == 255:
        image = rembg(image.convert("RGB"))
    torch.manual_seed(int(req["params"].get("seed", 0)))

    global _report
    job.stage("texture", 0)
    _report = lambda f: job.stage("texture", f)  # noqa: E731
    try:
        with torch.inference_mode():
            textured = pipeline(mesh, image=image)
    finally:
        _report = None
    job.check()
    return textured.export(file_type="glb")


serve(generate)
