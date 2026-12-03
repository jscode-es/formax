"""
ForMax managed engine for TRELLIS (image-large). Runs inside the model's venv with
cwd = TRELLIS source dir.

Real intermediate geometry:
  1. sparse structure → occupied voxel coordinates (64³)   → points(source=voxels)
  2. decoded gaussians → positions + colours                → points(source=gaussians)
Coordinates are sent in the same orientation as the exported GLB (to_glb rotates
(x, y, z) → (x, z, -y)), so the preview lines up with the final model.
TRELLIS samplers expose no per-step hook, so stage progress is unknown (null).
"""
import argparse
import os
import sys

os.environ.setdefault("SPCONV_ALGO", "native")
os.environ.setdefault("ATTN_BACKEND", "xformers")
sys.path.insert(0, os.getcwd())

from formax_protocol import log, serve  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--model_path", default="microsoft/TRELLIS-image-large")
args = parser.parse_args()

import numpy as np  # noqa: E402
import torch  # noqa: E402
from trellis.pipelines import TrellisImageTo3DPipeline  # noqa: E402
from trellis.utils import postprocessing_utils  # noqa: E402

log(f"Loading {args.model_path}")
pipeline = TrellisImageTo3DPipeline.from_pretrained(args.model_path)
pipeline.cuda()

SH_C0 = 0.28209479177387814
MAX_GAUSSIANS = 150_000


def to_glb_space(xyz: np.ndarray) -> np.ndarray:
    return np.stack([xyz[:, 0], xyz[:, 2], -xyz[:, 1]], axis=1)


def send_voxels(job, coords: torch.Tensor) -> None:
    c = coords[:, 1:].float().cpu().numpy()
    res = int(c.max()) + 1 if len(c) else 64
    res = 64 if res <= 64 else res
    xyz = (c + 0.5) / res - 0.5
    job.points("voxels", to_glb_space(xyz), resolution=res)


def send_gaussians(job, g) -> None:
    xyz = g.get_xyz.detach().float().cpu().numpy()
    colors = None
    try:
        dc = g._features_dc.detach().float().reshape(len(xyz), -1)[:, :3].cpu().numpy()
        colors = np.clip(0.5 + SH_C0 * dc, 0.0, 1.0)
    except Exception as exc:  # noqa: BLE001 — colours are optional
        log(f"Gaussian colours unavailable: {exc}")
    if len(xyz) > MAX_GAUSSIANS:
        idx = np.random.default_rng(0).choice(len(xyz), MAX_GAUSSIANS, replace=False)
        xyz = xyz[idx]
        colors = colors[idx] if colors is not None else None
    job.points("gaussians", to_glb_space(xyz), colors=colors)


def generate(job):
    p = job.request["params"]
    images = [im for im in job.images()]
    if not images:
        raise ValueError("TRELLIS needs at least one image")
    steps = int(p["steps"])
    ss_params = {"steps": min(steps, 50), "cfg_strength": float(p["guidance"])}
    slat_params = {"steps": min(steps, 50), "cfg_strength": 3.0}
    multi = len(images) > 1 and hasattr(pipeline, "inject_sampler_multi_image")

    with torch.inference_mode():
        job.stage("preprocess", None)
        images = [pipeline.preprocess_image(im) for im in images]
        job.stage("condition", None)
        cond = pipeline.get_cond(images if multi else images[:1])
        if multi:
            cond["neg_cond"] = cond["neg_cond"][:1]
        torch.manual_seed(int(p["seed"]))

        job.stage("structure", None)
        if multi:
            with pipeline.inject_sampler_multi_image("sparse_structure_sampler", len(images), ss_params["steps"], mode="stochastic"):
                coords = pipeline.sample_sparse_structure(cond, 1, ss_params)
        else:
            coords = pipeline.sample_sparse_structure(cond, 1, ss_params)
        send_voxels(job, coords)

        job.stage("latent", None)
        if multi:
            with pipeline.inject_sampler_multi_image("slat_sampler", len(images), slat_params["steps"], mode="stochastic"):
                slat = pipeline.sample_slat(cond, coords, slat_params)
        else:
            slat = pipeline.sample_slat(cond, coords, slat_params)

        job.stage("decode", None)
        outputs = pipeline.decode_slat(slat, ["gaussian", "mesh"])
        send_gaussians(job, outputs["gaussian"][0])

    job.stage("mesh", None)
    faces = int(p.get("faceCount", 0))
    # to_glb simplifies by ratio; keep the default unless a face budget is given.
    simplify = 0.95
    try:
        n_faces = int(outputs["mesh"][0].faces.shape[0])
        if faces > 0 and n_faces > 0:
            simplify = float(min(0.98, max(0.0, 1.0 - faces / n_faces)))
    except Exception:  # noqa: BLE001
        pass
    # to_glb always bakes the gaussian colours into a texture.
    job.stage("texture", None)
    glb = postprocessing_utils.to_glb(
        outputs["gaussian"][0],
        outputs["mesh"][0],
        simplify=simplify,
        texture_size=int(p.get("textureSize", 1024)),
    )
    return glb.export(file_type="glb")


serve(generate)
