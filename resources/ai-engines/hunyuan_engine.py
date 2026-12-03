"""
ForMax managed engine for Hunyuan3D-2 (mini). Runs inside the model's venv with
cwd = model source dir. Weights resolve from $HY3DGEN_MODELS (prefetched by the app).

Real progress: the DiT pipeline reports each denoising step through its callback.
Hunyuan streams no intermediate geometry, so the app shows a *visual* preview.
"""
import argparse
import inspect
import sys

from formax_protocol import log, serve

parser = argparse.ArgumentParser()
parser.add_argument("--model_path", default="tencent/Hunyuan3D-2mini")
parser.add_argument("--subfolder", default="hunyuan3d-dit-v2-mini")
parser.add_argument("--texgen_model_path", default="tencent/Hunyuan3D-2")
parser.add_argument("--device", default="cuda")
args = parser.parse_args()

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


def paint_pipeline():
    global _paint
    if _paint is None:
        from hy3dgen.texgen import Hunyuan3DPaintPipeline

        _paint = Hunyuan3DPaintPipeline.from_pretrained(args.texgen_model_path)
    return _paint


def generate(job):
    req = job.request
    p = req["params"]
    images = job.images()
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
