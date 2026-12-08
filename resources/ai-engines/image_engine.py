"""
ForMax managed engine for image models (ADR 0034): description -> PNG, task "image".
Runs inside the model's venv (diffusers), with cwd = an empty working folder.

  --kind zimage  ForMax Image Pro  = Z-Image Turbo (Tongyi-MAI, Apache-2.0), 8 steps, no CFG.
                 With less than ~20 GB of VRAM the 6B transformer is loaded in 4-bit NF4
                 (bitsandbytes) and the rest moves to the GPU only while it runs (model CPU
                 offload), so it fits 8-12 GB cards. Without bitsandbytes it falls back to
                 sequential offload (slow, but it runs).
  --kind sdxl    ForMax Image Lite = SDXL base 1.0 (CreativeML Open RAIL++-M) with the fp16 VAE fix.
                 With --ip_adapter_path it also takes a style image (B6.7, ADR 0041): IP-Adapter Plus
                 ViT-H for SDXL (h94, Apache-2.0) applied only to the style block of the UNet
                 (InstantStyle), so the picture borrows the look of the image, not its content.

The prompt arrives complete (the app adds the modelling style), so the engine adds nothing to it.
Real progress: one step per denoising step (callback_on_step_end), reported as "preprocess";
cancelling is checked at every step.
"""
import argparse
import base64
import io
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from formax_protocol import log, serve  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--kind", choices=("zimage", "sdxl"), required=True)
parser.add_argument("--model_path", required=True)
parser.add_argument("--vae_path", default="")
parser.add_argument("--ip_adapter_path", default="")
parser.add_argument("--device", default="cuda")
args = parser.parse_args()

log("Importing diffusers")
import torch  # noqa: E402

pipe = None
# True once the IP-Adapter is in the SDXL pipeline (then every call passes an image, blank when unused).
has_adapter = False
IP_WEIGHT = "ip-adapter-plus_sdxl_vit-h.safetensors"
SIZE = 1024
# Z-Image Turbo: 9 scheduler steps = 8 transformer passes (the published recipe), no guidance.
SETTINGS = {"zimage": {"steps": 9, "guidance": 0.0}, "sdxl": {"steps": 30, "guidance": 6.0}}


def vram_gb() -> float:
    if args.device != "cuda" or not torch.cuda.is_available():
        return 0.0
    return torch.cuda.get_device_properties(0).total_memory / 1024**3


def load_zimage():
    from diffusers import ZImagePipeline

    dtype = torch.bfloat16 if args.device == "cuda" else torch.float32
    kwargs = {"torch_dtype": dtype}
    low = args.device == "cuda" and vram_gb() < 20
    quantized = False
    if low:
        try:
            from diffusers import PipelineQuantizationConfig

            kwargs["quantization_config"] = PipelineQuantizationConfig(
                quant_backend="bitsandbytes_4bit",
                quant_kwargs={"load_in_4bit": True, "bnb_4bit_quant_type": "nf4", "bnb_4bit_compute_dtype": dtype},
                components_to_quantize=["transformer"],
            )
            quantized = True
        except Exception as exc:  # noqa: BLE001 — bitsandbytes missing or too old
            log(f"4-bit loading unavailable ({exc}); using sequential offload")
    log(f"Loading Z-Image Turbo ({'4-bit transformer, ' if quantized else ''}{vram_gb():.0f} GB VRAM)")
    p = ZImagePipeline.from_pretrained(args.model_path, **kwargs)
    if args.device != "cuda":
        p.to(args.device)
    elif quantized or not low:
        p.enable_model_cpu_offload()
    else:
        p.enable_sequential_cpu_offload()
    return p


def load_sdxl():
    from diffusers import AutoencoderKL, StableDiffusionXLPipeline

    dtype = torch.float16 if args.device in ("cuda", "mps") else torch.float32
    kwargs = {"torch_dtype": dtype, "use_safetensors": True}
    if dtype == torch.float16:
        kwargs["variant"] = "fp16"
    if args.vae_path and os.path.isdir(args.vae_path):
        kwargs["vae"] = AutoencoderKL.from_pretrained(args.vae_path, torch_dtype=dtype)
    log("Loading SDXL")
    p = StableDiffusionXLPipeline.from_pretrained(args.model_path, **kwargs)
    load_adapter(p)
    if args.device == "cuda" and vram_gb() < 12:
        p.enable_model_cpu_offload()
    else:
        p.to(args.device)
    return p


def load_adapter(p):
    """The style adapter, before the pipeline moves to the GPU (CPU offload must hook its encoder too)."""
    global has_adapter
    root = args.ip_adapter_path
    if not root or not os.path.isfile(os.path.join(root, "sdxl_models", IP_WEIGHT)):
        return
    try:
        p.load_ip_adapter(root, subfolder="sdxl_models", weight_name=IP_WEIGHT, image_encoder_folder="models/image_encoder")
        has_adapter = True
        log("Style adapter ready")
    except Exception as exc:  # noqa: BLE001 — drawing without a style image still works
        log(f"Style adapter not loaded: {exc}")


def style_scale(strength: float):
    """InstantStyle: only the style block (up.block_0, attention 1) reads the image."""
    return {"up": {"block_0": [0.0, strength, 0.0]}}


def decode_image(item):
    from PIL import Image

    return Image.open(io.BytesIO(base64.b64decode(item["data"]))).convert("RGB")


def pipeline():
    """Loaded on the first request and kept for the next ones."""
    global pipe
    if pipe is None:
        if not os.path.isdir(args.model_path):
            raise ValueError(f"Model files not found: {args.model_path}. Repair the model in AI > Manage models")
        pipe = load_zimage() if args.kind == "zimage" else load_sdxl()
    return pipe


def generate(job):
    req = job.request
    if req.get("task") != "image":
        raise ValueError(f"This model only draws images (task {req.get('task')!r})")
    prompt = (req.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Empty description")
    params = req.get("params") or {}
    seed = int(params.get("seed", 42))
    # Square side in pixels, a multiple of 64 (the app offers 768, 1024 and 1280).
    size = max(512, min(1536, int(params.get("size") or SIZE) // 64 * 64))
    settings = SETTINGS[args.kind]
    steps = settings["steps"]
    job.stage("preprocess", 0)
    p = pipeline()
    job.check()

    def on_step(_pipe, i, _t, kwargs):
        job.check()
        job.stage("preprocess", (i + 1) / steps)
        return kwargs

    call = {
        "prompt": prompt,
        "num_inference_steps": steps,
        "guidance_scale": settings["guidance"],
        "width": size,
        "height": size,
        "generator": torch.Generator(device="cpu").manual_seed(seed),
        "callback_on_step_end": on_step,
    }
    style = req.get("style_image")
    if style and args.kind != "sdxl":
        log("This model ignores the style image")
    if has_adapter:
        from PIL import Image

        strength = max(0.0, min(1.0, float(params.get("styleStrength", 0.6)))) if style else 0.0
        p.set_ip_adapter_scale(style_scale(strength))
        call["ip_adapter_image"] = decode_image(style) if style else Image.new("RGB", (224, 224), "white")
    elif style:
        log("Style adapter missing: drawing without the style image (repair ForMax Image Lite)")
    negative = (req.get("negative") or "").strip()
    # Without guidance (Z-Image Turbo) a negative prompt does nothing.
    if negative and settings["guidance"] > 1:
        call["negative_prompt"] = negative
    try:
        image = p(**call).images[0]
    except TypeError as exc:
        if "callback_on_step_end" not in str(exc):
            raise
        call.pop("callback_on_step_end")  # an older pipeline without step callbacks
        image = p(**call).images[0]
    job.check()
    out = io.BytesIO()
    image.convert("RGB").save(out, format="PNG")
    return out.getvalue()


serve(generate)
