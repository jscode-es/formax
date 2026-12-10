"""
ForMax managed engine for Hunyuan3D-2 (mini). Runs inside the model's venv with
cwd = model source dir. Weights resolve from $HY3DGEN_MODELS (prefetched by the app).

Real progress: the DiT pipeline reports each denoising step through its callback.
Early shape (B6.5, ADR 0039): a few times during the flow-matching denoising the final latent is
estimated from the current one and the model's velocity, decoded on a coarse 64³ grid and its
surface cells are sent as points (source=surface), like TripoSG. Skipped when VRAM is short or the
pipeline is not shaped as expected; the app then keeps its visual preview.

Text → 3D: the prompt becomes an image with HunyuanDiT v1.1 (distilled), the text → image
model Tencent pairs with Hunyuan3D-2, loaded on first use with CPU offload so it fits next
to the shape model on 8–12 GB GPUs; that image then goes through the image → 3D path.

Fast mode (FlashVDM, ADR 0043): with --turbo_subfolder, a request with params.fast runs the
distilled turbo DiT with the FlashVDM decoder in 5 steps. One pipeline is kept in memory: switching
between normal and fast reloads it (a few seconds).

Hunyuan3D-2.1 (ForMax Shape Ultra, ADR 0043): --package hy3dshape loads the same flow-matching
pipeline from the 2.1 repository's hy3dshape folder (image → 3D only; no text, no painter).
"""
import argparse
import faulthandler
import gc
import importlib
import inspect
import os
import sys

from formax_protocol import log, serve

parser = argparse.ArgumentParser()
parser.add_argument("--model_path", default="tencent/Hunyuan3D-2mini")
parser.add_argument("--subfolder", default="hunyuan3d-dit-v2-mini")
parser.add_argument("--texgen_model_path", default="tencent/Hunyuan3D-2")
parser.add_argument("--device", default="cuda")
parser.add_argument("--t2i_model_path", default="")
parser.add_argument("--turbo_subfolder", default="", help="distilled DiT for the fast mode (FlashVDM)")
parser.add_argument("--package", choices=("hy3dgen", "hy3dshape"), default="hy3dgen")
parser.add_argument("--checkpoint", choices=("safetensors", "ckpt"), default="safetensors")
args = parser.parse_args()

if args.package == "hy3dshape":
    # Hunyuan3D-2.1 keeps its shape package in <source>/hy3dshape/hy3dshape (not installed).
    sys.path.insert(0, os.path.join(os.getcwd(), "hy3dshape"))

# Import the text → image pipeline before anything else loads: on Windows, importing it once
# the shape model and rembg (onnxruntime) are up hung inside the DLL load of a SciPy extension
# (scipy.integrate._odepack, seen with faulthandler on 2026-12-05). Importing loads no weights.
HunyuanDiTPAGPipeline = None
if args.t2i_model_path:
    log("Text to image: importing HunyuanDiT")
    faulthandler.dump_traceback_later(120, repeat=True, file=sys.stderr)
    try:
        from diffusers import HunyuanDiTPAGPipeline  # noqa: E402
    finally:
        faulthandler.cancel_dump_traceback_later()

import torch  # noqa: E402

PKG = args.package
BackgroundRemover = importlib.import_module(f"{PKG}.rembg").BackgroundRemover
if PKG == "hy3dgen":
    _shapegen = importlib.import_module("hy3dgen.shapegen")
    _post = _shapegen
else:
    _shapegen = importlib.import_module("hy3dshape.pipelines")
    try:
        _post = importlib.import_module("hy3dshape.postprocessors")
    except Exception as exc:  # noqa: BLE001 — the clean-up steps are optional
        _post = None
        log(f"Mesh clean-up unavailable: {type(exc).__name__}: {exc}")
Hunyuan3DDiTFlowMatchingPipeline = _shapegen.Hunyuan3DDiTFlowMatchingPipeline


def _post_step(name):
    """A mesh clean-up step of the package (identity when it does not have it)."""
    cls = getattr(_post, name, None) if _post is not None else None
    return cls() if cls is not None else None


FLOATERS, DEGENERATE, REDUCER = _post_step("FloaterRemover"), _post_step("DegenerateFaceRemover"), _post_step("FaceReducer")

# Early shape preview: the scheduler's step is wrapped to remember the model's velocity and the
# next sigma (the pipeline's callback only receives the scheduler output, not the velocity).
PREVIEW_RESOLUTION = 64  # cells per side: ~275k queries, a fraction of a second on a consumer GPU
PREVIEW_UPDATES = 8
PREVIEW_BOUNDS = 1.01  # the box the pipeline extracts the final mesh from (box_v)
PREVIEW_MIN_FREE_VRAM = 1.5 * 1024**3
FAST_STEPS = 5  # the turbo DiT is distilled for 5 steps (FlashVDM)
_last_step = {}
try:
    VanillaVolumeDecoder = importlib.import_module(f"{PKG}{'.shapegen' if PKG == 'hy3dgen' else ''}.models.autoencoders.volume_decoders").VanillaVolumeDecoder
except Exception as exc:  # noqa: BLE001 — an unexpected package only loses the preview
    VanillaVolumeDecoder = None
    log(f"Early shape preview unavailable: {type(exc).__name__}: {exc}")

# The loaded pipeline and what it supports (set by load_pipeline).
pipeline = None
loaded_fast = None
HAS_CALLBACK = CALLBACK_STEPS_KW = PREVIEW_AVAILABLE = False
_preview_decoder = None


def load_pipeline(fast: bool) -> None:
    """Loads the normal or the turbo (FlashVDM) DiT, freeing the other one first."""
    global pipeline, loaded_fast, HAS_CALLBACK, CALLBACK_STEPS_KW, PREVIEW_AVAILABLE, _preview_decoder
    fast = bool(fast and args.turbo_subfolder)
    if pipeline is not None and loaded_fast == fast:
        return
    if pipeline is not None:
        pipeline = None
        _last_step.clear()
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    subfolder = args.turbo_subfolder if fast else args.subfolder
    log(f"Loading {args.model_path}/{subfolder} on {args.device}{' (fast: FlashVDM)' if fast else ''}")
    load_kwargs = dict(subfolder=subfolder, use_safetensors=args.checkpoint == "safetensors", device=args.device)
    # Half precision only where the device supports it well; CPU runs in float32.
    if args.device == "cpu" and "dtype" in inspect.signature(Hunyuan3DDiTFlowMatchingPipeline.from_pretrained).parameters:
        load_kwargs["dtype"] = torch.float32
    p = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(args.model_path, **load_kwargs)
    if fast:
        try:
            # Marching cubes on the CPU-friendly path: "dmc" would need the diso extension.
            p.enable_flashvdm(mc_algo="mc")
        except Exception as exc:  # noqa: BLE001 — the turbo DiT alone is still faster
            log(f"FlashVDM decoder unavailable, turbo DiT only: {type(exc).__name__}: {exc}")
    pipeline, loaded_fast = p, fast

    params = inspect.signature(p.__call__).parameters
    # The flow-matching pipeline takes the callback through **kwargs (kwargs.pop("callback")), so the
    # signature alone does not show it: look at the source too.
    try:
        call_source = inspect.getsource(type(p).__call__)
    except (OSError, TypeError):
        call_source = ""
    HAS_CALLBACK = "callback" in params or 'pop("callback"' in call_source
    CALLBACK_STEPS_KW = "callback_steps" in params or 'pop("callback_steps"' in call_source
    if not HAS_CALLBACK:
        log("Pipeline has no step callback: progress will be reported as unknown")

    PREVIEW_AVAILABLE = False
    if VanillaVolumeDecoder is None:
        return
    try:
        sched = p.scheduler
        orig_step = sched.step

        def remembering_step(model_output, timestep, sample, *a, **kw):
            idx = sched.step_index
            out = orig_step(model_output, timestep, sample, *a, **kw)
            try:
                _last_step["velocity"] = model_output
                _last_step["sigma_next"] = float(sched.sigmas[(idx if idx is not None else sched.step_index - 1) + 1])
            except Exception:  # noqa: BLE001
                _last_step.clear()
            return out

        sched.step = remembering_step
        PREVIEW_AVAILABLE = HAS_CALLBACK and hasattr(p.vae, "geo_decoder") and hasattr(p.vae, "scale_factor")
        _preview_decoder = VanillaVolumeDecoder() if PREVIEW_AVAILABLE else None
    except Exception as exc:  # noqa: BLE001 — an unexpected pipeline only loses the preview
        log(f"Early shape preview unavailable: {type(exc).__name__}: {exc}")


# Fast mode is the default in the app: start with the variant the first request will most likely use.
load_pipeline(fast=bool(args.turbo_subfolder))
rembg = BackgroundRemover()


def send_preview_shape(job, sample) -> None:
    """Estimated final latent → surface cells of a coarse grid → job.points(surface)."""
    if torch.cuda.is_available() and torch.cuda.mem_get_info()[0] < PREVIEW_MIN_FREE_VRAM:
        return  # the generation needs the memory more than the preview
    velocity, sigma_next = _last_step.get("velocity"), _last_step.get("sigma_next")
    if velocity is None or sigma_next is None:
        return
    # Flow matching here runs sigma 0 → 1 with the data at 1: x1 = x + (1 − sigma) · v.
    x1 = sample.float() + (1.0 - sigma_next) * velocity.float()
    vae = pipeline.vae
    latents = vae(x1.to(next(vae.parameters()).dtype) / vae.scale_factor)
    logits = _preview_decoder(latents, vae.geo_decoder, bounds=PREVIEW_BOUNDS, octree_resolution=PREVIEW_RESOLUTION, num_chunks=40000, enable_pbar=False)[0]
    # Whatever the sign convention, the box corner is outside the object.
    inside = (logits > 0) != bool(logits[0, 0, 0] > 0)
    pad = torch.nn.functional.pad(inside[None, None].float(), (1, 1, 1, 1, 1, 1), value=0.0)[0, 0] > 0.5
    neighbours_inside = (
        pad[2:, 1:-1, 1:-1] & pad[:-2, 1:-1, 1:-1] & pad[1:-1, 2:, 1:-1] & pad[1:-1, :-2, 1:-1] & pad[1:-1, 1:-1, 2:] & pad[1:-1, 1:-1, :-2]
    )
    cells = torch.nonzero(inside & ~neighbours_inside)
    n = logits.shape[0]
    if cells.shape[0] < 32 or cells.shape[0] > n * n * 12:
        return  # nothing recognisable yet (empty, or a noisy blob filling the box)
    cell = 2 * PREVIEW_BOUNDS / (n - 1)
    # Grid index i, j, k is x, y, z (meshgrid "ij"), the same space as the final mesh. Jitter inside
    # each cell so the cloud does not look like a voxel grid.
    xyz = -PREVIEW_BOUNDS + cells.float() * cell + (torch.rand(cells.shape, device=cells.device) - 0.5) * cell
    job.points("surface", xyz.cpu().numpy(), resolution=n)

_paint = None
_t2i = None

# Prompt additions of Hunyuan3D-2's own text2image.py (HunyuanDiT understands Chinese best):
# white background, 3D style, best quality / the usual artefacts to avoid.
T2I_POSITIVE = ",白色背景,3D风格,最佳质量"
T2I_NEGATIVE = (
    "文本,特写,裁剪,出框,最差质量,低质量,JPEG伪影,PGLY,重复,病态,残缺,多余的手指,变异的手,画得不好的手,"
    "画得不好的脸,变异,畸形,模糊,脱水,糟糕的解剖学,糟糕的比例,多余的肢体,克隆的脸,毁容,恶心的比例,"
    "畸形的肢体,缺失的手臂,缺失的腿,额外的手臂,额外的腿,融合的手指,手指太多,长脖子"
)
T2I_STEPS = 25


def text_to_image(job, prompt, seed, negative=None):
    global _t2i
    if not args.t2i_model_path:
        raise ValueError("Text to 3D needs the text-to-image weights: repair Hunyuan3D-2 in AI › Manage models")
    if _t2i is None:
        # The PAG pipeline directly (imported at startup): AutoPipelineForText2Image would import
        # every diffusers pipeline.
        log(f"Text to image: loading {args.t2i_model_path}")
        dtype = torch.float32 if args.device == "cpu" else torch.float16
        _t2i = HunyuanDiTPAGPipeline.from_pretrained(
            args.t2i_model_path, torch_dtype=dtype, pag_applied_layers=["blocks.(16|17|18|19)"]
        )
        if args.device == "cuda":
            _t2i.enable_model_cpu_offload()  # one component on the GPU at a time
        else:
            _t2i.to(args.device)
        log("Text to image: ready")

    def on_step(_pipe, step, _t, kw):
        job.stage("preprocess", (step + 1) / T2I_STEPS)
        return kw

    generator = torch.Generator(device="cpu").manual_seed(int(seed))
    with torch.inference_mode():
        image = _t2i(
            # Up to 400 characters: room for a style after the description (mT5 reads 256 tokens).
            prompt=prompt[:400] + T2I_POSITIVE,
            negative_prompt=T2I_NEGATIVE + ("," + negative[:400] if negative else ""),
            num_inference_steps=T2I_STEPS,
            pag_scale=1.3,
            width=1024,
            height=1024,
            generator=generator,
            callback_on_step_end=on_step,
        ).images[0]
    if args.device == "cuda":
        torch.cuda.empty_cache()  # give the shape model its memory back
    log("Text to image: done")
    return image


def paint_pipeline():
    global _paint
    if PKG != "hy3dgen":
        raise ValueError("This model makes shapes only: use Texture with AI")
    if _paint is None:
        from hy3dgen.texgen import Hunyuan3DPaintPipeline

        _paint = Hunyuan3DPaintPipeline.from_pretrained(args.texgen_model_path)
    return _paint


def draw_reference(job):
    """Task "image": a reference image drawn from a description (to texture a model that has none)."""
    import io

    req = job.request
    prompt = (req.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Write how the model should look")
    job.stage("preprocess", 0)
    image = text_to_image(job, prompt, req["params"]["seed"], req.get("negative"))
    job.check()
    buf = io.BytesIO()
    image.convert("RGB").save(buf, format="PNG")
    return buf.getvalue()


def generate(job):
    req = job.request
    if req.get("task") == "image":
        return draw_reference(job)
    p = req["params"]
    images = job.images()
    if req.get("mode") == "text":
        prompt = (req.get("prompt") or "").strip()
        if not prompt:
            raise ValueError("Write what to generate")
        job.stage("preprocess", 0)
        drawn = text_to_image(job, prompt, p["seed"], req.get("negative"))
        job.reference(drawn)  # kept with the model: AI texturing needs a reference image
        images = [drawn.convert("RGBA")]
    if not images:
        raise ValueError("Hunyuan3D needs an image")

    fast = bool(p.get("fast")) and bool(args.turbo_subfolder)
    if fast != loaded_fast:
        job.stage("preprocess", None)
        load_pipeline(fast)

    job.stage("preprocess", None)
    image = rembg(images[0].convert("RGB")) if images[0].getextrema()[3][0] == 255 else images[0]

    job.stage("condition", None)
    steps = FAST_STEPS if fast else int(p["steps"])
    kwargs = dict(
        image=image,
        num_inference_steps=steps,
        guidance_scale=float(p["guidance"]),
        octree_resolution=int(p["octreeResolution"]),
        generator=torch.manual_seed(int(p["seed"])),
        output_type="trimesh",
    )
    if HAS_CALLBACK:
        every = max(1, steps // PREVIEW_UPDATES)
        preview = {"on": PREVIEW_AVAILABLE}

        def on_step(step, _t, outputs):
            # Real fraction of completed denoising steps.
            job.stage("latent", (step + 1) / steps)
            if step + 1 >= steps:
                job.stage("mesh", None)  # volume decoding + marching cubes follow
            # The silhouette every few steps, never on the last one (the real mesh follows).
            elif preview["on"] and (step + 1) % every == 0:
                try:
                    send_preview_shape(job, getattr(outputs, "prev_sample", outputs))
                except Exception as exc:  # noqa: BLE001 — the preview must never break a generation
                    preview["on"] = False
                    log(f"Early shape preview turned off: {type(exc).__name__}: {exc}")

        kwargs["callback"] = on_step
        if CALLBACK_STEPS_KW:
            kwargs["callback_steps"] = 1  # popped without a default: `i % None` would fail
    else:
        job.stage("latent", None)

    with torch.inference_mode():
        mesh = pipeline(**kwargs)[0]
    job.stage("mesh", None)
    if FLOATERS is not None:
        mesh = FLOATERS(mesh)
    if DEGENERATE is not None:
        mesh = DEGENERATE(mesh)
    if REDUCER is not None and int(p.get("faceCount", 0)) > 0:
        mesh = REDUCER(mesh, max_facenum=int(p["faceCount"]))

    if p.get("texture"):
        job.stage("texture", None)
        try:
            mesh = paint_pipeline()(mesh, image=image)
        except Exception as exc:  # noqa: BLE001 — texture is optional: keep the shape
            log(f"Texture generation unavailable: {exc}")
    job.check()
    return mesh.export(file_type="glb")


serve(generate)
