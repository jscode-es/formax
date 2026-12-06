"""
ForMax managed engine for TripoSG (VAST-AI, MIT): image → 3D shape, ~8 GB of VRAM.
Runs inside the model's venv with cwd = TripoSG source dir.

License-clean on purpose (ADR 0025):
  - the background is removed with rembg (U^2-Net, Apache-2.0), not RMBG-1.4 (non-commercial);
  - the mesh is extracted with marching cubes (scikit-image) instead of the `diso` CUDA
    extension, which needs a compiler on Windows (use_flash_decoder=False).
Text → 3D: the description is drawn first with SDXL 1.0 (Open RAIL++-M, no territorial
restriction), loaded on the first text request and kept in system memory between uses (model
CPU offload: only the active component sits on the GPU, next to TripoSG). The drawn image is
sent back so the app keeps it with the model as its reference.
Real progress: one step per denoising step (callback_on_step_end). Geometry only (no texture):
the app textures it afterwards if the user asks.
Early shape: every few steps the engine estimates the finished latents from the current step
(rectified flow: x0 = x_t + sigma * velocity), decodes them on a coarse 64^3 grid and sends the
surface as points (source=surface), so the viewport shows the object's silhouette from the first
steps and refines it while the real mesh is being made.
"""
import argparse
import faulthandler
import os
import sys
import tempfile

sys.path.insert(0, os.getcwd())
sys.path.insert(0, os.path.join(os.getcwd(), "scripts"))

from formax_protocol import log, serve  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--model_path", required=True)
parser.add_argument("--device", default="cuda")
parser.add_argument("--t2i_model_path", default="")
parser.add_argument("--t2i_vae_path", default="")
args = parser.parse_args()

# Import order matters on Windows: SciPy extensions (pulled in by scikit-image in TripoSG's
# pipeline) hang inside their DLL load when imported after onnxruntime (rembg) is up — the same
# deadlock seen with Hunyuan3D-2 (see hunyuan_engine.py). So the pipeline goes first, rembg last.
# faulthandler prints where it is stuck if an import ever takes more than five minutes.
faulthandler.dump_traceback_later(300, repeat=True, file=sys.stderr)
log("Importing TripoSG")
from triposg.pipelines.pipeline_triposg import TripoSGPipeline  # noqa: E402
from image_process import prepare_image  # noqa: E402
import numpy as np  # noqa: E402
import torch  # noqa: E402
import trimesh  # noqa: E402

log("Importing rembg")
from rembg import new_session, remove  # noqa: E402

faulthandler.cancel_dump_traceback_later()

log(f"Loading {args.model_path}")
dtype = torch.float16 if args.device == "cuda" else torch.float32
pipe = TripoSGPipeline.from_pretrained(args.model_path).to(args.device, dtype)
rembg_session = new_session("u2net")


t2i = None
DRAW_STYLE = "single object, centered, full view, 3d render, clean shapes, soft studio lighting, plain white background"
DRAW_NEGATIVE = "multiple objects, cropped, cut off, text, watermark, logo, busy background, scenery, frame, blurry"


def draw(job, prompt: str, negative: str, seed: int):
    """Description → image with SDXL (loaded on first use)."""
    global t2i
    if not args.t2i_model_path or not os.path.isdir(args.t2i_model_path):
        raise ValueError("The text model (SDXL) is not installed: update TripoSG in AI > Manage models")
    if t2i is None:
        from diffusers import AutoencoderKL, StableDiffusionXLPipeline

        log("Loading SDXL")
        kwargs = {"torch_dtype": dtype, "variant": "fp16", "use_safetensors": True}
        if args.t2i_vae_path and os.path.isdir(args.t2i_vae_path):
            kwargs["vae"] = AutoencoderKL.from_pretrained(args.t2i_vae_path, torch_dtype=dtype)
        t2i = StableDiffusionXLPipeline.from_pretrained(args.t2i_model_path, **kwargs)
        if args.device == "cuda":
            t2i.enable_model_cpu_offload()
        else:
            t2i.to(args.device)
    steps = 30

    def on_step(_pipe, i, _t, kwargs):
        job.stage("preprocess", (i + 1) / steps)
        return kwargs

    full_negative = ", ".join(x for x in (DRAW_NEGATIVE, negative) if x)
    image = t2i(
        prompt=f"{prompt}, {DRAW_STYLE}",
        negative_prompt=full_negative,
        num_inference_steps=steps,
        guidance_scale=6.0,
        width=1024,
        height=1024,
        generator=torch.Generator(device="cpu").manual_seed(seed),
        callback_on_step_end=on_step,
    ).images[0]
    job.reference(image)
    return image


def with_alpha(image):
    """RGBA with the object cut out: keeps a real alpha channel, else removes the background."""
    if image.mode == "RGBA" and image.getextrema()[3][0] < 250:
        return image
    return remove(image.convert("RGB"), session=rembg_session).convert("RGBA")


def simplify(mesh: trimesh.Trimesh, faces: int) -> trimesh.Trimesh:
    if faces <= 0 or len(mesh.faces) <= faces:
        return mesh
    try:
        import pymeshlab

        ms = pymeshlab.MeshSet()
        ms.add_mesh(pymeshlab.Mesh(vertex_matrix=mesh.vertices, face_matrix=mesh.faces))
        ms.meshing_merge_close_vertices()
        ms.meshing_decimation_quadric_edge_collapse(targetfacenum=faces)
        m = ms.current_mesh()
        return trimesh.Trimesh(vertices=m.vertex_matrix(), faces=m.face_matrix())
    except Exception as exc:  # noqa: BLE001 — the app can reduce polygons later
        log(f"Simplification skipped: {exc}")
        return mesh


# Early shape preview (see the module docstring): grid resolution, updates per generation, cap.
PREVIEW_DEPTH = 6  # 2^6 = 64 cells per side: ~262k queries, a fraction of a second on a consumer GPU
PREVIEW_UPDATES = 8
PREVIEW_BOUNDS = 1.005  # same box the pipeline extracts the final mesh from


def send_preview_shape(job, latents, velocity, sigma_next) -> None:
    """Estimated final latents → surface points of a coarse grid → job.points(surface)."""
    x0 = latents.float() if velocity is None else latents.float() + float(sigma_next) * velocity.float()
    x0 = x0.to(pipe.vae.dtype)
    n = 2 ** PREVIEW_DEPTH
    axis = torch.linspace(-PREVIEW_BOUNDS, PREVIEW_BOUNDS, n, device=x0.device, dtype=x0.dtype)
    grid = torch.stack(torch.meshgrid(axis, axis, axis, indexing="ij"), dim=-1).view(1, -1, 3)
    logits = pipe.vae.decode(x0, sampled_points=grid).sample.view(n, n, n).float()
    # Whatever the model's sign convention, the box corner is outside the object.
    inside = (logits > 0) != bool(logits[0, 0, 0] > 0)
    # Surface cells: inside, with at least one of the six neighbours outside.
    pad = torch.nn.functional.pad(inside[None, None].float(), (1, 1, 1, 1, 1, 1), value=0.0)[0, 0] > 0.5
    neighbours_inside = (
        pad[2:, 1:-1, 1:-1] & pad[:-2, 1:-1, 1:-1] & pad[1:-1, 2:, 1:-1] & pad[1:-1, :-2, 1:-1] & pad[1:-1, 1:-1, 2:] & pad[1:-1, 1:-1, :-2]
    )
    cells = torch.nonzero(inside & ~neighbours_inside)
    if cells.shape[0] < 32 or cells.shape[0] > n * n * 12:
        return  # nothing recognisable yet (empty or a noisy blob filling the box)
    cell = 2 * PREVIEW_BOUNDS / (n - 1)
    # Jitter inside each cell so the cloud does not look like a voxel grid.
    xyz = -PREVIEW_BOUNDS + cells.float() * cell + (torch.rand(cells.shape, device=cells.device) - 0.5) * cell
    job.points("surface", xyz.cpu().numpy(), resolution=n)


def generate(job):
    p = job.request["params"]
    if job.request.get("mode") == "text":
        prompt = str(job.request.get("prompt") or "").strip()
        if not prompt:
            raise ValueError("Write a description first")
        job.stage("preprocess", 0.0)
        images = [draw(job, prompt[:400], str(job.request.get("negative") or "").strip(), int(p["seed"]))]
    else:
        images = job.images()
    if not images:
        raise ValueError("TripoSG needs an image")
    steps = max(1, min(int(p["steps"]), 100))

    job.stage("preprocess", None)
    # prepare_image only reads files; with a valid alpha channel it skips its own matting.
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "input.png")
        with_alpha(images[0]).save(path)
        image = prepare_image(path, bg_color=np.array([1.0, 1.0, 1.0]), rmbg_net=None)

    job.stage("condition", None)

    every = max(1, steps // PREVIEW_UPDATES)
    preview = {"on": True}

    def on_step(pipeline, i, _t, kwargs):
        job.stage("latent", (i + 1) / steps)
        # The silhouette: on the first step and every few after it, never on the last (the real mesh follows).
        if preview["on"] and i < steps - 1 and (i == 0 or (i + 1) % every == 0):
            try:
                sched = pipeline.scheduler
                sigma_next = sched.sigmas[sched.step_index] if sched.step_index is not None else 0.0
                send_preview_shape(job, kwargs["latents"], kwargs.get("noise_pred"), sigma_next)
            except Exception as exc:  # noqa: BLE001 — the preview must never break a generation
                preview["on"] = False
                log(f"Early shape preview turned off: {type(exc).__name__}: {exc}")
        return kwargs

    with torch.inference_mode():
        out = pipe(
            image=image,
            generator=torch.Generator(device=pipe.device).manual_seed(int(p["seed"])),
            num_inference_steps=steps,
            guidance_scale=float(p["guidance"]) or 7.0,
            use_flash_decoder=False,
            callback_on_step_end=on_step,
            callback_on_step_end_tensor_inputs=["latents", "noise_pred"],
        ).samples[0]

    job.stage("mesh", None)
    mesh = trimesh.Trimesh(out[0].astype(np.float32), np.ascontiguousarray(out[1]))
    mesh = simplify(mesh, int(p.get("faceCount", 0)))
    return mesh.export(file_type="glb")


serve(generate)
