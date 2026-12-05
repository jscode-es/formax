"""
ForMax managed engine for Hunyuan3D-2 (mini). Runs inside the model's venv with
cwd = model source dir. Weights resolve from $HY3DGEN_MODELS (prefetched by the app).

Real progress: the DiT pipeline reports each denoising step through its callback.
Hunyuan streams no intermediate geometry, so the app shows a *visual* preview.

Text → 3D: the prompt becomes an image with HunyuanDiT v1.1 (distilled), the text → image
model Tencent pairs with Hunyuan3D-2, loaded on first use with CPU offload so it fits next
to the shape model on 8–12 GB GPUs; that image then goes through the image → 3D path.
"""
import argparse
import faulthandler
import inspect
import sys

from formax_protocol import log, serve

parser = argparse.ArgumentParser()
parser.add_argument("--model_path", default="tencent/Hunyuan3D-2mini")
parser.add_argument("--subfolder", default="hunyuan3d-dit-v2-mini")
parser.add_argument("--texgen_model_path", default="tencent/Hunyuan3D-2")
parser.add_argument("--device", default="cuda")
parser.add_argument("--t2i_model_path", default="")
args = parser.parse_args()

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
from hy3dgen.rembg import BackgroundRemover  # noqa: E402
from hy3dgen.shapegen import DegenerateFaceRemover, FaceReducer, FloaterRemover, Hunyuan3DDiTFlowMatchingPipeline  # noqa: E402

log(f"Loading {args.model_path}/{args.subfolder} on {args.device}")
load_kwargs = dict(subfolder=args.subfolder, use_safetensors=True, device=args.device)
# Half precision only where the device supports it well; CPU runs in float32.
if args.device == "cpu" and "dtype" in inspect.signature(Hunyuan3DDiTFlowMatchingPipeline.from_pretrained).parameters:
    load_kwargs["dtype"] = torch.float32
pipeline = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(args.model_path, **load_kwargs)
rembg = BackgroundRemover()
_params = inspect.signature(pipeline.__call__).parameters
HAS_CALLBACK = "callback" in _params
if not HAS_CALLBACK:
    log("Pipeline has no step callback: progress will be reported as unknown")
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
        raise ValueError("Hunyuan3D-2 needs an image")

    job.stage("preprocess", None)
    image = rembg(images[0].convert("RGB")) if images[0].getextrema()[3][0] == 255 else images[0]

    job.stage("condition", None)
    steps = int(p["steps"])
    kwargs = dict(
        image=image,
        num_inference_steps=steps,
        guidance_scale=float(p["guidance"]),
        octree_resolution=int(p["octreeResolution"]),
        generator=torch.manual_seed(int(p["seed"])),
        output_type="trimesh",
    )
    if HAS_CALLBACK:
        def on_step(step, _t, _latents):
            # Real fraction of completed denoising steps.
            job.stage("latent", (step + 1) / steps)
            if step + 1 >= steps:
                job.stage("mesh", None)  # volume decoding + marching cubes follow

        kwargs["callback"] = on_step
        if "callback_steps" in _params:
            kwargs["callback_steps"] = 1
    else:
        job.stage("latent", None)

    with torch.inference_mode():
        mesh = pipeline(**kwargs)[0]
    job.stage("mesh", None)
    mesh = FloaterRemover()(mesh)
    mesh = DegenerateFaceRemover()(mesh)
    if int(p.get("faceCount", 0)) > 0:
        mesh = FaceReducer()(mesh, max_facenum=int(p["faceCount"]))

    if p.get("texture"):
        job.stage("texture", None)
        try:
            mesh = paint_pipeline()(mesh, image=image)
        except Exception as exc:  # noqa: BLE001 — texture is optional: keep the shape
            log(f"Texture generation unavailable: {exc}")
    job.check()
    return mesh.export(file_type="glb")


serve(generate)
