"""
ForMax managed engine for TRELLIS.2 image → 3D (B19.1, ADR 0046): one image in, a mesh with PBR
materials (base colour, metallic, roughness, alpha) out, in one pass.
Runs inside the model's venv with cwd = TRELLIS.2 source dir; weights are local (prefetched by the
app, HF_HUB_OFFLINE=1). Same load-time fixes as the texturing engine (formax_trellis2.py), low_vram
on: each model moves to the GPU only while it runs, which is what fits 12 GB.

Input: task "generate", mode "single" (the front image if several are sent); params.resolution
512 / 1024 / 1536 (pipeline 512, 1024_cascade, 1536_cascade; default 1024), params.steps (each of
the three samplers; default 12), params.seed, params.faceCount (mesh budget), params.textureSize.
Output: GLB with a PBR material (ForMax fits it to the scene).
Progress: structure (sparse structure sampler), latent (shape sampler; twice in the cascades),
texture (texture sampler), mesh (decode + remesh + UV + bake). Voxels are sent as soon as the
sparse structure exists.
"""
import argparse
import os
import sys
import time

sys.path.insert(0, os.getcwd())  # the trellis2 package lives in the source dir (not installed)

from formax_protocol import log, serve  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--model_path", required=True)
parser.add_argument("--dino_path", required=True)
parser.add_argument("--weights_dir", required=True)
args = parser.parse_args()

import numpy as np  # noqa: E402
import torch  # noqa: E402
import formax_trellis2  # noqa: E402

formax_trellis2.install()

import o_voxel  # noqa: E402
from trellis2.pipelines import Trellis2ImageTo3DPipeline  # noqa: E402

config = formax_trellis2.local_config(args.model_path, "pipeline.json", "formax_pipeline.json", args.dino_path, args.weights_dir)
started = time.time()
log(f"Loading TRELLIS.2 image-to-3D from {args.model_path}")
pipeline = Trellis2ImageTo3DPipeline.from_pretrained(args.model_path, config_file=config)
pipeline.cuda()
log(f"TRELLIS.2 loaded in {time.time() - started:.1f} s")

PIPELINE_TYPE = {512: "512", 1024: "1024_cascade", 1536: "1536_cascade"}

# Progress: every sampler step reports a fraction of its stage. Hooks are a nicety: generation
# works without them.
_progress = {"report": None, "stage": "structure", "done": 0, "total": 1}


def _hook(sampler_name: str, stage: str) -> None:
    sampler = getattr(pipeline, sampler_name)
    once = sampler.sample_once

    def sample_once(*a, **kw):
        out = once(*a, **kw)
        p = _progress
        if p["report"] is not None and p["stage"] == stage:
            p["done"] += 1
            p["report"](stage, min(1.0, p["done"] / max(1, p["total"])))
        return out

    sampler.sample_once = sample_once


try:
    _hook("sparse_structure_sampler", "structure")
    _hook("shape_slat_sampler", "latent")
    _hook("tex_slat_sampler", "texture")
except Exception as exc:  # noqa: BLE001
    log(f"TRELLIS.2 progress unavailable: {exc}")


def _enter(job, stage: str, total: int) -> None:
    _progress.update(stage=stage, done=0, total=total)
    job.stage(stage, 0)


def to_glb_space(xyz: np.ndarray) -> np.ndarray:
    # TRELLIS works Z-up; o_voxel.postprocess.to_glb swaps to Y-up the same way.
    return np.stack([xyz[:, 0], xyz[:, 2], -xyz[:, 1]], axis=1)


AABB = [[-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]]


def remesh(vertices, faces, resolution: int, budget: int, band: float = 1):
    """
    Dual-contouring remesh, as o_voxel.postprocess.to_glb(remesh=True, remesh_band=1, remesh_project=0)
    does it, then a first simplification to 3x the budget, as its remesh path does with no BVH. The
    raw remesh at 1024 has millions of faces: handing it whole to to_glb(remesh=False) builds a BVH
    on it and can fill a 12 GB card, after which the driver spills to system RAM and the job crawls.
    """
    import cumesh

    t0 = time.time()
    m = cumesh.CuMesh()
    m.init(vertices.cuda(), faces.cuda())
    m.fill_holes(max_hole_perimeter=3e-2)
    v, f = m.read()
    aabb = torch.tensor(AABB, dtype=torch.float32, device=v.device)
    scale = (aabb[1] - aabb[0]).max().item()
    bvh = cumesh.cuBVH(v, f)
    v, f = cumesh.remeshing.remesh_narrow_band_dc(
        v, f,
        center=aabb.mean(dim=0),
        scale=(resolution + 3 * band) / resolution * scale,
        resolution=resolution,
        band=band,
        project_back=0,
        bvh=bvh,
    )
    del bvh
    raw = len(f)
    m.init(v, f)
    del v, f
    m.simplify(budget * 3)
    v, f = m.read()
    del m
    torch.cuda.empty_cache()
    log(f"TRELLIS.2 remesh: {raw} → {len(f)} faces in {time.time() - t0:.1f} s")
    return v, f


def generate(job):
    req = job.request
    if req.get("task", "shape") != "shape" or req.get("mode") == "text":
        raise ValueError("ForMax Shape Max 2 builds models from an image")
    images = job.images()
    if not images:
        raise ValueError("An image is needed")
    if len(images) > 1:
        log("ForMax Shape Max 2 uses the front image only (several views come later)")
    p = req.get("params", {})
    requested = int(p.get("resolution", 1024))
    resolution = 512 if requested < 1024 else (1536 if requested >= 1536 else 1024)
    pipeline_type = PIPELINE_TYPE[resolution]
    steps = max(4, min(50, int(p.get("steps", 12))))
    faces = max(5_000, min(1_000_000, int(p.get("faceCount", 200_000)) or 200_000))
    texture_size = max(512, min(4096, int(p.get("textureSize", 2048))))
    sampler = {"steps": steps}

    # Stage-by-stage instead of pipeline.run(), to report progress and send the voxels early.
    _progress["report"] = lambda stage, f: job.stage(stage, f)
    torch.cuda.reset_peak_memory_stats()
    t0 = time.time()
    try:
        with torch.no_grad():
            job.stage("preprocess", None)
            image = pipeline.preprocess_image(images[0])
            job.stage("condition", None)
            torch.manual_seed(int(p.get("seed", 42)))
            cond_512 = pipeline.get_cond([image], 512)
            cond_1024 = pipeline.get_cond([image], 1024) if resolution > 512 else None

            _enter(job, "structure", steps)
            ss_res = 32 if pipeline_type != "1024" else 64
            coords = pipeline.sample_sparse_structure(cond_512, ss_res, 1, sampler)
            c = coords[:, 1:].float().cpu().numpy()
            job.points("voxels", to_glb_space((c + 0.5) / ss_res - 0.5), resolution=ss_res)

            if resolution == 512:
                _enter(job, "latent", steps)
                shape_slat = pipeline.sample_shape_slat(cond_512, pipeline.models["shape_slat_flow_model_512"], coords, sampler)
                _enter(job, "texture", steps)
                tex_slat = pipeline.sample_tex_slat(cond_512, pipeline.models["tex_slat_flow_model_512"], shape_slat, sampler)
                res = 512
            else:
                _enter(job, "latent", steps * 2)  # 512 pass, then the high-resolution pass
                shape_slat, res = pipeline.sample_shape_slat_cascade(
                    cond_512, cond_1024,
                    pipeline.models["shape_slat_flow_model_512"], pipeline.models["shape_slat_flow_model_1024"],
                    512, resolution, coords, sampler,
                )
                if res != resolution:
                    log(f"TRELLIS.2 lowered the resolution to {res} (token limit)")
                _enter(job, "texture", steps)
                tex_slat = pipeline.sample_tex_slat(cond_1024, pipeline.models["tex_slat_flow_model_1024"], shape_slat, sampler)
            job.check()
            torch.cuda.empty_cache()

            job.stage("mesh", None)
            mesh = pipeline.decode_latent(shape_slat, tex_slat, res)[0]
    finally:
        _progress["report"] = None
    job.check()
    vertices, mesh_faces = remesh(mesh.vertices, mesh.faces, res, faces)
    t_glb = time.time()
    # Decimate + UV + bake from the voxel attributes. remesh=False takes to_glb's staged path
    # (simplify, repair, fill holes, simplify, unify orientations): its remesh path simplifies in one
    # go with no cleanup, which tears the surface apart at app budgets (40 k faces, not 1 M).
    glb = o_voxel.postprocess.to_glb(
        vertices=vertices,
        faces=mesh_faces,
        attr_volume=mesh.attrs,
        coords=mesh.coords,
        attr_layout=pipeline.pbr_attr_layout,
        grid_size=res,
        aabb=AABB,
        decimation_target=faces,
        texture_size=texture_size,
        remesh=False,
    )
    log(f"TRELLIS.2 to_glb (clean, UV, bake): {time.time() - t_glb:.1f} s")
    t_fill = time.time()
    filled = formax_trellis2.fix_texture_coverage(glb.visual.material)
    if filled:
        log(f"TRELLIS.2: {filled} texels outside the voxel attributes inpainted in {time.time() - t_fill:.1f} s")
    peak = torch.cuda.max_memory_allocated() / 2**30
    log(f"BENCH trellis2 image: {time.time() - t0:.1f} s, peak VRAM {peak:.2f} GB, resolution {res}, steps {steps}, faces {len(glb.faces)}")
    job.check()
    return glb.export(file_type="glb")


serve(generate)
