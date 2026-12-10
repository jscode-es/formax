"""
ForMax managed engine for ForMax Parts = Hunyuan3D-Part (Tencent; ADR 0045). Runs inside the
model's venv with cwd = the Hunyuan3D-Part source folder.

  task "parts", mode "segment"   P3-SAM: one part label per triangle of the given mesh → JSON
                                 { "labels": [...] } (-1 = no part). The app splits the object.
  task "parts", mode "complete"  X-Part: every part generated as a new closed mesh → GLB, one mesh
                                 per part, fitted back onto the input's box.

The mesh arrives as GLB (object space). Both modes share one pipeline (PartFormerPipeline with its
P3-SAM box predictor), loaded on the first request.

Sonata (the point-cloud backbone of both) uses FlashAttention by default and torch_scatter: without
flash_attn it is loaded with enable_flash=False (smaller patches, as Sonata's README suggests), and
without torch_scatter a pure-PyTorch stand-in (shims/torch_scatter) is used.
"""
import argparse
import base64
import importlib
import io
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from formax_protocol import log, serve  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--model_path", required=True, help="local copy of tencent/Hunyuan3D-Part")
parser.add_argument("--sonata_dir", default="", help="where Sonata's weights are kept")
parser.add_argument("--device", default="cuda")
args = parser.parse_args()

SRC = os.getcwd()
# partgen (X-Part) and P3-SAM import their modules by folder, as the demos do.
for folder in (os.path.join(SRC, "XPart"), os.path.join(SRC, "XPart", "partgen"), os.path.join(SRC, "P3-SAM")):
    if os.path.isdir(folder) and folder not in sys.path:
        sys.path.insert(0, folder)

try:
    import torch_scatter  # noqa: F401
except ImportError:
    sys.path.insert(0, os.path.join(HERE, "shims"))
    log("torch_scatter not installed: using ForMax's PyTorch stand-in")

import numpy as np  # noqa: E402
import torch  # noqa: E402
import trimesh  # noqa: E402

try:
    import flash_attn  # noqa: F401

    HAS_FLASH = True
except ImportError:
    HAS_FLASH = False


def patch_sonata() -> None:
    """Sonata's loader: weights kept in the app's folder, and no FlashAttention when it is missing."""
    for name in ("models.sonata", "partgen.models.sonata"):
        try:
            mod = importlib.import_module(name)
        except Exception:  # noqa: BLE001 — the other spelling may be the one in use
            continue
        orig = getattr(mod, "load", None)
        if orig is None or getattr(orig, "_formax", False):
            continue

        def load(*a, _orig=orig, **kw):
            if args.sonata_dir:
                kw["download_root"] = args.sonata_dir
            if not HAS_FLASH:
                cfg = dict(kw.get("custom_config") or {})
                cfg.setdefault("enable_flash", False)
                cfg.setdefault("enc_patch_size", [1024] * 5)
                kw["custom_config"] = cfg
            return _orig(*a, **kw)

        load._formax = True
        mod.load = load
        log(f"Sonata loader patched ({name}; FlashAttention {'on' if HAS_FLASH else 'off'})")


pipeline = None


def load_pipeline():
    global pipeline
    if pipeline is not None:
        return pipeline
    patch_sonata()
    from partgen.partformer_pipeline import PartFormerPipeline

    log(f"Loading Hunyuan3D-Part from {args.model_path}")
    p = PartFormerPipeline.from_pretrained(model_path=args.model_path, device=args.device)
    # Its __call__ reads self.device / self.dtype, which only to() sets.
    p.to(device=args.device, dtype=torch.float32)
    pipeline = p
    return p


def read_mesh(job) -> trimesh.Trimesh:
    data = base64.b64decode(job.request["mesh"])
    # process=False: keep the triangles in the app's order, so labels match them one to one.
    loaded = trimesh.load(io.BytesIO(data), file_type="glb", process=False, force="mesh")
    if not isinstance(loaded, trimesh.Trimesh) or len(loaded.faces) == 0:
        raise ValueError("The object has no triangles")
    return loaded


def labels_for(original: trimesh.Trimesh, used: trimesh.Trimesh, labels: np.ndarray) -> np.ndarray:
    """Labels for the original triangles when the predictor cleaned the mesh (nearest triangle centre)."""
    labels = np.asarray(labels).reshape(-1)
    if used is None or len(used.faces) == len(original.faces) == len(labels):
        return labels
    from scipy.spatial import cKDTree

    _, nearest = cKDTree(used.triangles_center).query(original.triangles_center)
    return labels[nearest]


def segment(job, mesh: trimesh.Trimesh) -> bytes:
    p = load_pipeline()
    job.stage("condition", None)
    seed = int(job.request.get("params", {}).get("seed", 42))
    out = p.bbox_predictor.predict_aabb(mesh.copy(), post_process=True, seed=seed)
    _aabb, face_ids, used = out[0], out[1], (out[2] if len(out) > 2 else None)
    labels = labels_for(mesh, used, face_ids).astype(np.int64)
    parts = len(set(int(v) for v in labels if v >= 0))
    log(f"P3-SAM: {parts} parts over {len(labels)} triangles")
    return json.dumps({"labels": labels.tolist()}).encode("utf-8")


def fit_to(scene: trimesh.Scene, target: trimesh.Trimesh) -> trimesh.Scene:
    """X-Part works in a normalised box: put the parts back onto the input's box (uniform scale)."""
    lo, hi = scene.bounds
    tlo, thi = target.bounds
    size = float(np.max(hi - lo)) or 1.0
    scale = float(np.max(thi - tlo)) / size
    matrix = np.eye(4)
    matrix[:3, :3] *= scale
    matrix[:3, 3] = (tlo + thi) / 2 - (lo + hi) / 2 * scale
    scene.apply_transform(matrix)
    return scene


def complete(job, mesh: trimesh.Trimesh) -> bytes:
    p = load_pipeline()
    params = job.request.get("params", {})
    seed = int(params.get("seed", 42))
    resolution = max(256, min(512, int(params.get("octreeResolution", 512))))
    job.stage("condition", None)
    job.stage("latent", None)
    generator = torch.Generator(device=args.device).manual_seed(seed)
    with torch.inference_mode():
        out = p(mesh=mesh.copy(), seed=seed, generator=generator, octree_resolution=resolution, output_type="trimesh")
    scene = out[0] if isinstance(out, tuple) else out
    if isinstance(scene, trimesh.Trimesh):
        scene = trimesh.Scene(scene)
    if not isinstance(scene, trimesh.Scene) or not scene.geometry:
        raise ValueError("X-Part returned no parts")
    job.stage("mesh", None)
    scene = fit_to(scene, mesh)
    log(f"X-Part: {len(scene.geometry)} parts")
    return scene.export(file_type="glb")


def generate(job):
    req = job.request
    if req.get("task") != "parts":
        raise ValueError(f"This model works on parts (task {req.get('task')!r})")
    job.stage("preprocess", None)
    mesh = read_mesh(job)
    return complete(job, mesh) if req.get("mode") == "complete" else segment(job, mesh)


serve(generate)
