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
  --kind hunyuanimage3  ForMax Image Max = HunyuanImage-3.0 (Tencent Hunyuan Community License,
                 ADR 0043): an 80B mixture of experts loaded with transformers' remote code and
                 spread over every GPU (device_map "auto"); needs ~240 GB of VRAM in total. Its own
                 sampler has no step callback: progress is reported as unknown.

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
parser.add_argument("--kind", choices=("zimage", "sdxl", "hunyuanimage3"), required=True)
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
SETTINGS = {"zimage": {"steps": 9, "guidance": 0.0}, "sdxl": {"steps": 30, "guidance": 6.0}, "hunyuanimage3": {"steps": 50, "guidance": 0.0}}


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


def load_hunyuanimage3():
    """HunyuanImage-3.0 through its own remote code (shipped with the weights)."""
    from transformers import AutoModelForCausalLM

    gpus = torch.cuda.device_count() if torch.cuda.is_available() else 0
    total = sum(torch.cuda.get_device_properties(i).total_memory for i in range(gpus)) / 1024**3
    log(f"Loading HunyuanImage-3.0 over {gpus} GPU(s), {total:.0f} GB of VRAM in total")
    if total < 200:
        log("Less VRAM than Tencent asks for (3 × 80 GB): layers that do not fit go to system memory and it will be very slow")
    kwargs = dict(attn_implementation="sdpa", trust_remote_code=True, torch_dtype="auto", device_map="auto", moe_impl="eager")
    try:
        import flashinfer  # noqa: F401 — optional: up to 3× faster mixture-of-experts layers

        kwargs["moe_impl"] = "flashinfer"
    except ImportError:
        pass
    model = AutoModelForCausalLM.from_pretrained(args.model_path, **kwargs)
    model.load_tokenizer(args.model_path)
    return model


def draw_hunyuanimage3(model, prompt: str, seed: int, size: int):
    """One picture; the arguments the installed remote code does not take are left out."""
    import inspect

    call = {"prompt": prompt, "seed": seed, "image_size": f"{size}x{size}", "diff_infer_steps": SETTINGS["hunyuanimage3"]["steps"], "stream": True}
    try:
        params = inspect.signature(model.generate_image).parameters
        if not any(p.kind == p.VAR_KEYWORD for p in params.values()):
            call = {k: v for k, v in call.items() if k in params}
    except (TypeError, ValueError):
        pass
    image = model.generate_image(**call)
    # The Instruct variants return (text, images); the base model returns the image.
    if isinstance(image, tuple):
        image = image[-1]
    if isinstance(image, list):
        image = image[0]
    return image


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
        pipe = {"zimage": load_zimage, "sdxl": load_sdxl, "hunyuanimage3": load_hunyuanimage3}[args.kind]()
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

    if args.kind == "hunyuanimage3":
        if req.get("style_image"):
            log("This model ignores the style image")
        job.stage("preprocess", None)  # its sampler reports no steps
        negative = (req.get("negative") or "").strip()
        # No negative prompt in its API: the things to avoid go into the description.
        image = draw_hunyuanimage3(p, f"{prompt}\nAvoid: {negative}" if negative else prompt, seed, size)
        job.check()
        out = io.BytesIO()
        image.convert("RGB").save(out, format="PNG")
        return out.getvalue()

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
