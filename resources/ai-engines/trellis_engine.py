"""
ForMax managed engine for TRELLIS (image-large, and text-large for text prompts). Runs inside
the model's venv with cwd = TRELLIS source dir.

Text → 3D loads TRELLIS-text-large on the first text request. Its decoders are the image
model's (pipeline.json points at the Hub), and its CLIP text encoder is prefetched by the
installer: both are redirected to the local weights so generating never needs the network.
Only one pipeline sits on the GPU at a time; the other waits in system memory.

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


def _xformers_works() -> bool:
    """The published xformers wheels have no kernels for some GPUs (e.g. Blackwell, sm_120)."""
    try:
        import torch
        import xformers.ops as xops

        q = torch.randn(1, 16, 2, 64, device="cuda", dtype=torch.float16)
        xops.memory_efficient_attention(q, q, q)
        return True
    except Exception as e:  # noqa: BLE001
        log(f"xformers unusable on this GPU, using PyTorch attention: {str(e).splitlines()[0]}")
        return False


if os.environ.get("ATTN_BACKEND") == "xformers" and not _xformers_works():
    import xformers
    import formax_xops

    # Dense attention: PyTorch's SDPA. DINOv2 (image encoder): its plain attention path.
    # Sparse attention only knows xformers/flash_attn: it gets the SDPA stand-in as xformers.ops.
    os.environ["ATTN_BACKEND"] = "sdpa"
    os.environ["SPARSE_ATTN_BACKEND"] = "xformers"
    os.environ["XFORMERS_DISABLED"] = "1"
    sys.modules["xformers.ops"] = formax_xops
    xformers.ops = formax_xops

parser = argparse.ArgumentParser()
parser.add_argument("--model_path", default="microsoft/TRELLIS-image-large")
parser.add_argument("--text_model_path", default="")
parser.add_argument("--weights_dir", default="")
args = parser.parse_args()

import numpy as np  # noqa: E402
import torch  # noqa: E402
import trellis.models as trellis_models  # noqa: E402
from trellis.pipelines import TrellisImageTo3DPipeline  # noqa: E402
from trellis.utils import postprocessing_utils  # noqa: E402

log(f"Loading {args.model_path}")
image_pipeline = TrellisImageTo3DPipeline.from_pretrained(args.model_path)
image_pipeline.cuda()
text_pipeline = None
on_gpu = "image"

IMAGE_REPOS = ("JeffreyXiang/TRELLIS-image-large/", "microsoft/TRELLIS-image-large/")
_load_model = trellis_models.from_pretrained


def _local_model(path, *a, **kw):
    """Hub paths of the image model's checkpoints → the local image-large snapshot."""
    for prefix in IMAGE_REPOS:
        if isinstance(path, str) and path.startswith(prefix):
            local = os.path.join(args.model_path, path[len(prefix):])
            if os.path.exists(local + ".json"):
                return _load_model(local, *a, **kw)
    return _load_model(path, *a, **kw)


trellis_models.from_pretrained = _local_model


def use(which: str):
    """Puts the requested pipeline on the GPU (loading the text one the first time)."""
    global text_pipeline, on_gpu
    if which == "text" and text_pipeline is None:
        if not args.text_model_path or not os.path.isdir(args.text_model_path):
            raise ValueError("TRELLIS text model is not installed: repair the model in Settings > AI")
        from trellis.pipelines import TrellisTextTo3DPipeline

        init_text = TrellisTextTo3DPipeline._init_text_cond_model

        def local_text(self, name):
            local = os.path.join(args.weights_dir, name) if args.weights_dir else ""
            return init_text(self, local if local and os.path.isdir(local) else name)

        TrellisTextTo3DPipeline._init_text_cond_model = local_text
        if on_gpu == "image":
            image_pipeline.to(torch.device("cpu"))
            torch.cuda.empty_cache()
            on_gpu = "none"
        log(f"Loading {args.text_model_path}")
        text_pipeline = TrellisTextTo3DPipeline.from_pretrained(args.text_model_path)
        text_pipeline.cuda()
        on_gpu = "text"
    if which == on_gpu:
        return image_pipeline if which == "image" else text_pipeline
    if on_gpu == "image":
        image_pipeline.to(torch.device("cpu"))
    elif on_gpu == "text" and text_pipeline is not None:
        text_pipeline.to(torch.device("cpu"))
    torch.cuda.empty_cache()
    (image_pipeline if which == "image" else text_pipeline).cuda()
    on_gpu = which
    return image_pipeline if which == "image" else text_pipeline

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
    if job.request.get("mode") == "text":
        return generate_text(job, p)
    pipeline = use("image")
    images = [im for im in job.images()]
    if not images:
        raise ValueError("TRELLIS needs at least one image")
    steps = int(p["steps"])
    ss_params = {"steps": min(steps, 50), "cfg_strength": float(p["guidance"])}
    slat_params = {"steps": min(steps, 50), "cfg_strength": 3.0}
    multi = len(images) > 1 and hasattr(pipeline, "inject_sampler_multi_image")

    # no_grad, not inference_mode: to_glb bakes the texture with autograd on these tensors.
    with torch.no_grad():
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

    return to_glb_bytes(job, p, outputs)


def generate_text(job, p):
    prompt = str(job.request.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Write a description first")
    pipeline = use("text")
    steps = int(p["steps"])
    ss_params = {"steps": min(steps, 50), "cfg_strength": float(p["guidance"]) or 7.5}
    slat_params = {"steps": min(steps, 50), "cfg_strength": 7.5}
    # no_grad, not inference_mode: to_glb bakes the texture with autograd on these tensors.
    with torch.no_grad():
        job.stage("condition", None)
        cond = pipeline.get_cond([prompt])
        torch.manual_seed(int(p["seed"]))
        job.stage("structure", None)
        coords = pipeline.sample_sparse_structure(cond, 1, ss_params)
        send_voxels(job, coords)
        job.stage("latent", None)
        slat = pipeline.sample_slat(cond, coords, slat_params)
        job.stage("decode", None)
        outputs = pipeline.decode_slat(slat, ["gaussian", "mesh"])
        send_gaussians(job, outputs["gaussian"][0])
    return to_glb_bytes(job, p, outputs)


def to_glb_bytes(job, p, outputs):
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
