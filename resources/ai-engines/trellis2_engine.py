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


def _sync(stage: str) -> None:
    # CUDA reports a failed kernel at the next sync, often steps later: name the step it came from.
    try:
        torch.cuda.synchronize()
    except Exception as e:
        raise RuntimeError(f"CUDA failed by '{stage}': {e}") from e


def _cleanup(m) -> None:
    m.remove_duplicate_faces()
    m.remove_degenerate_faces()
    # Deleting the extra faces of a non-manifold edge keeps the surface closed; cumesh's
    # repair_non_manifold_edges splits vertices instead, which leaves cracks in the shading.
    m.remove_non_manifold_faces()
    m.remove_small_connected_components(1e-5)
    m.fill_holes(max_hole_perimeter=3e-2)
    m.remove_unreferenced_vertices()


def build_glb(decoded, attr_layout, resolution: int, budget: int, texture_size: int, band: float = 1):
    """
    Mesh, UVs and PBR textures from the decoded TRELLIS.2 output; o_voxel.postprocess.to_glb's steps,
    rearranged:
    - dual-contouring remesh (no project_back: it costs VRAM, and half a voxel at 1024 is invisible);
    - simplified in stages (10x, 3x, budget) with cleanup after each: one big step escalates
      cumesh's error threshold and folds the surface;
    - textures sampled on the decoded mesh, not on the simplified one, which is what to_glb does
      with the mesh it is given.
    """
    import cv2
    import cumesh
    import nvdiffrast.torch as dr
    import trimesh
    import trimesh.visual
    from PIL import Image

    def vram() -> str:
        free, total = torch.cuda.mem_get_info()
        return f"card VRAM {(total - free) / 2**30:.1f} GB"

    t0 = time.time()
    _sync("decode")
    torch.cuda.empty_cache()
    log(f"TRELLIS.2 mesh: decoded {len(decoded.faces)} faces, {vram()}")
    aabb = torch.tensor(AABB, dtype=torch.float32, device="cuda")
    m = cumesh.CuMesh()
    m.init(decoded.vertices.cuda(), decoded.faces.cuda())
    m.fill_holes(max_hole_perimeter=3e-2)
    ref_v, ref_f = m.read()
    ref_bvh = cumesh.cuBVH(ref_v, ref_f)
    v, f = cumesh.remeshing.remesh_narrow_band_dc(
        ref_v, ref_f,
        center=aabb.mean(dim=0),
        scale=(resolution + 3 * band) / resolution * (aabb[1] - aabb[0]).max().item(),
        resolution=resolution,
        band=band,
        project_back=0,
        bvh=ref_bvh,
    )
    # The BVH is rebuilt for the bake: keeping it through the simplification of the raw remesh
    # (millions of faces) is what pushes a 12 GB card over.
    del ref_bvh
    _sync("remesh")
    raw = len(f)
    m.init(v, f)
    del v, f
    torch.cuda.empty_cache()
    log(f"TRELLIS.2 mesh: remesh {raw} faces in {time.time() - t0:.1f} s, {vram()}")
    for target in (budget * 10, budget * 3, budget):
        m.simplify(target)
        _cleanup(m)
        _sync(f"simplify to {target}")
    m.unify_face_orientations()
    _sync("unify orientations")
    log(f"TRELLIS.2 mesh: {m.num_faces} faces in {time.time() - t0:.1f} s, {vram()}")

    t1 = time.time()
    out_v, out_f, out_uv, vmaps = m.uv_unwrap(
        compute_charts_kwargs={"threshold_cone_half_angle_rad": np.radians(90.0), "refine_iterations": 0, "global_iterations": 1, "smooth_strength": 1},
        return_vmaps=True,
    )
    out_v, out_f, out_uv, vmaps = out_v.cuda(), out_f.cuda(), out_uv.cuda(), vmaps.cuda()
    m.compute_vertex_normals()
    out_n = m.read_vertex_normals()[vmaps]
    del m
    _sync("uv unwrap")
    torch.cuda.empty_cache()
    ref_bvh = cumesh.cuBVH(ref_v, ref_f)

    size = texture_size
    ctx = dr.RasterizeCudaContext()
    uvs = torch.cat([out_uv * 2 - 1, torch.zeros_like(out_uv[:, :1]), torch.ones_like(out_uv[:, :1])], dim=-1).unsqueeze(0)
    rast = torch.zeros((1, size, size, 4), device="cuda", dtype=torch.float32)
    for i in range(0, out_f.shape[0], 100_000):
        chunk, _ = dr.rasterize(ctx, uvs, out_f[i:i + 100_000], resolution=[size, size])
        hit = chunk[..., 3:4] > 0
        chunk[..., 3:4] += i
        rast = torch.where(hit, chunk, rast)
    mask = rast[0, ..., 3] > 0
    pos = dr.interpolate(out_v.unsqueeze(0), rast, out_f)[0][0][mask]
    _sync("rasterize")
    _, face_id, uvw = ref_bvh.unsigned_distance(pos, return_uvw=True)
    pos = (ref_v[ref_f[face_id.long()]] * uvw.unsqueeze(-1)).sum(dim=1)
    _sync("closest point")
    # The decoded mesh's own query (its voxel shape and origin), in chunks.
    chunk = 1 << 20
    sampled = torch.cat([decoded.query_attrs(pos[i:i + chunk]) for i in range(0, len(pos), chunk)])
    attrs = torch.zeros(size, size, sampled.shape[-1], device="cuda")
    attrs[mask] = sampled.float()
    _sync("sample attributes")
    del ref_bvh, ref_v, ref_f, rast, pos

    def channel(name):
        return np.clip(attrs[..., attr_layout[name]].cpu().numpy() * 255, 0, 255).astype(np.uint8)

    outside = (~mask).cpu().numpy().astype(np.uint8)
    base_color = cv2.inpaint(channel("base_color"), outside, 3, cv2.INPAINT_TELEA)
    metallic = cv2.inpaint(channel("metallic"), outside, 1, cv2.INPAINT_TELEA)[..., None]
    roughness = cv2.inpaint(channel("roughness"), outside, 1, cv2.INPAINT_TELEA)[..., None]
    alpha = cv2.inpaint(channel("alpha"), outside, 1, cv2.INPAINT_TELEA)[..., None]
    material = trimesh.visual.material.PBRMaterial(
        baseColorTexture=Image.fromarray(np.concatenate([base_color, alpha], axis=-1)),
        baseColorFactor=np.array([255, 255, 255, 255], dtype=np.uint8),
        metallicRoughnessTexture=Image.fromarray(np.concatenate([np.zeros_like(metallic), roughness, metallic], axis=-1)),
        metallicFactor=1.0,
        roughnessFactor=1.0,
        alphaMode="OPAQUE",
        doubleSided=True,
    )
    filled = formax_trellis2.fix_texture_coverage(material)

    verts = out_v.cpu().numpy()
    normals = out_n.cpu().numpy()
    uv = out_uv.cpu().numpy()
    verts[:, 1], verts[:, 2] = verts[:, 2], -verts[:, 1].copy()
    normals[:, 1], normals[:, 2] = normals[:, 2], -normals[:, 1].copy()
    uv[:, 1] = 1 - uv[:, 1]
    log(f"TRELLIS.2 UV + bake {size}px: {time.time() - t1:.1f} s, {filled} texels inpainted, {vram()}")
    return trimesh.Trimesh(
        vertices=verts,
        faces=out_f.cpu().numpy(),
        vertex_normals=normals,
        process=False,
        visual=trimesh.visual.TextureVisuals(uv=uv, material=material),
    )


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
    glb = build_glb(mesh, pipeline.pbr_attr_layout, res, faces, texture_size)
    peak = torch.cuda.max_memory_allocated() / 2**30
    log(f"BENCH trellis2 image: {time.time() - t0:.1f} s, peak VRAM {peak:.2f} GB, resolution {res}, steps {steps}, faces {len(glb.faces)}")
    job.check()
    return glb.export(file_type="glb")


serve(generate)
