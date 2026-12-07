"""
ForMax managed engine for TRELLIS.2 texturing (B6.8, ADR 0028): paints an existing mesh with PBR
materials (base colour, metallic, roughness) from one reference image.
Runs inside the model's venv with cwd = TRELLIS.2 source dir; weights are local (prefetched by the
app, HF_HUB_OFFLINE=1), so no token is needed here.

Changes against upstream, applied at load time without touching its files:
- the image encoder (DINOv3) loads from the local folder instead of the Hub id;
- background removal uses rembg/U²-Net instead of RMBG-2.0 (non-commercial license);
- low_vram mode on (models move to the GPU only while they run).

Input: task "texture" with the mesh as GLB + one reference image; params.resolution 512 or 1024
(default 512), params.textureSize, params.seed.
Output: the same shape with new UVs and PBR textures, as GLB (ForMax refits it to the original size).
Progress: one "texture" stage: preparing 0–10 %, shape encoding 10–20 %, texture sampling 20–80 %
(real sampler steps), decoding 80–85 %, baking to UVs 85–100 %.
"""
import argparse
import base64
import json
import os
import sys
import time
from io import BytesIO

sys.path.insert(0, os.getcwd())  # the trellis2 package lives in the source dir (not installed)

from formax_protocol import log, serve  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--model_path", required=True)
parser.add_argument("--dino_path", required=True)
args = parser.parse_args()

import numpy as np  # noqa: E402
import torch  # noqa: E402
import trimesh  # noqa: E402
from PIL import Image  # noqa: E402
from trellis2.pipelines import Trellis2TexturingPipeline  # noqa: E402
from trellis2.pipelines import rembg as trellis_rembg  # noqa: E402


class FormaxRembg:
    """rembg (U²-Net, Apache-2.0) with the interface TRELLIS.2 expects from its BiRefNet wrapper."""

    def __init__(self, **_kwargs):
        from rembg import new_session, remove

        self._session = new_session("u2net")
        self._remove = remove

    def to(self, _device):
        return self

    def cpu(self):
        return self

    def cuda(self):
        return self

    def __call__(self, image: Image.Image) -> Image.Image:
        return self._remove(image.convert("RGB"), session=self._session).convert("RGBA")


trellis_rembg.FormaxRembg = FormaxRembg

# xformers ships no attention kernels for the newest GPUs (e.g. RTX 50, compute capability 12.0):
# when it has none for the inputs, fall back to PyTorch's scaled_dot_product_attention, one block
# of the block-diagonal mask at a time (the sparse transformer's variable-length sequences).
import xformers.ops as _xops  # noqa: E402
import torch.nn.functional as _F  # noqa: E402

_mea = _xops.memory_efficient_attention
_use_sdpa = [False]


def _sdpa(q, k, v, scale=None):
    # [B, L, H, C] -> [B, H, L, C] and back
    o = _F.scaled_dot_product_attention(q.transpose(1, 2), k.transpose(1, 2), v.transpose(1, 2), scale=scale)
    return o.transpose(1, 2)


def _mea_compat(query, key, value, attn_bias=None, p=0.0, scale=None, **kwargs):
    if not _use_sdpa[0]:
        try:
            return _mea(query, key, value, attn_bias=attn_bias, p=p, scale=scale, **kwargs)
        except NotImplementedError as exc:
            log(f"xformers has no kernel for this GPU, using PyTorch SDPA: {str(exc).splitlines()[0]}")
            _use_sdpa[0] = True
    if attn_bias is None:
        return _sdpa(query, key, value, scale)
    qs = attn_bias.q_seqinfo.seqstart_py
    ks = attn_bias.k_seqinfo.seqstart_py
    out = torch.empty(query.shape[:-1] + (value.shape[-1],), dtype=query.dtype, device=query.device)
    for i in range(len(qs) - 1):
        out[:, qs[i]:qs[i + 1]] = _sdpa(query[:, qs[i]:qs[i + 1]], key[:, ks[i]:ks[i + 1]], value[:, ks[i]:ks[i + 1]], scale)
    return out


_xops.memory_efficient_attention = _mea_compat

# DINOv3 in recent transformers keeps its blocks under another attribute ("layers", or
# "encoder.layer") than the "layer" TRELLIS.2 reads: give it the attribute it expects.
from trellis2.modules import image_feature_extractor as _ife  # noqa: E402

_dino_init = _ife.DinoV3FeatureExtractor.__init__


def _dino_init_compat(self, *a, **kw):
    _dino_init(self, *a, **kw)
    m = self.model
    if not hasattr(m, "layer"):
        blocks = getattr(m, "layers", None) or getattr(getattr(m, "encoder", None), "layer", None) or getattr(getattr(m, "model", None), "layer", None)
        if blocks is None:
            raise RuntimeError("DINOv3: transformer blocks not found in this transformers version")
        m.layer = blocks
    if not hasattr(m, "rope_embeddings"):
        rope = getattr(m, "rope_embed", None) or getattr(m, "rotary_emb", None)
        if rope is not None:
            m.rope_embeddings = rope


_ife.DinoV3FeatureExtractor.__init__ = _dino_init_compat

# A config next to the upstream one, pointing at the local DINOv3 and at rembg.
with open(os.path.join(args.model_path, "texturing_pipeline.json"), "r", encoding="utf-8") as f:
    config = json.load(f)
config["args"]["image_cond_model"]["args"]["model_name"] = args.dino_path
config["args"]["rembg_model"] = {"name": "FormaxRembg", "args": {}}
config["args"]["low_vram"] = True
LOCAL_CONFIG = "formax_texturing_pipeline.json"
with open(os.path.join(args.model_path, LOCAL_CONFIG), "w", encoding="utf-8") as f:
    json.dump(config, f)

started = time.time()
log(f"Loading TRELLIS.2 texturing from {args.model_path}")
pipeline = Trellis2TexturingPipeline.from_pretrained(args.model_path, config_file=LOCAL_CONFIG)
pipeline.cuda()
log(f"TRELLIS.2 loaded in {time.time() - started:.1f} s")

# Progress hooks (a nicety: texturing works without them).
_report = None


def _mark(fraction):
    if _report is not None:
        _report(fraction)


def _phase(name, start):
    original = getattr(pipeline, name)

    def wrapped(*a, **kw):
        _mark(start)
        return original(*a, **kw)

    setattr(pipeline, name, wrapped)


try:
    _phase("preprocess_image", 0.02)
    _phase("get_cond", 0.06)
    _phase("encode_shape_slat", 0.10)
    _phase("sample_tex_slat", 0.20)
    _phase("decode_tex_slat", 0.80)
    _phase("postprocess_mesh", 0.85)
    sampler = pipeline.tex_slat_sampler
    _sample_once = sampler.sample_once
    _steps = int(pipeline.tex_slat_sampler_params.get("steps", 12)) or 12
    _done = [0]

    def sample_once(*a, **kw):
        out = _sample_once(*a, **kw)
        _done[0] += 1
        _mark(0.20 + 0.60 * min(1.0, _done[0] / _steps))
        return out

    sampler.sample_once = sample_once
except Exception as exc:  # noqa: BLE001
    log(f"TRELLIS.2 progress unavailable: {exc}")
    _done = [0]


def load_mesh(b64: str) -> trimesh.Trimesh:
    loaded = trimesh.load(BytesIO(base64.b64decode(b64)), file_type="glb", force="mesh", process=False)
    if not isinstance(loaded, trimesh.Trimesh) or len(loaded.faces) == 0:
        raise ValueError("The mesh to texture is empty")
    return loaded


def generate(job):
    req = job.request
    if req.get("task") != "texture":
        raise ValueError("This engine only textures existing meshes")
    images = job.images()
    if not images:
        raise ValueError("A reference image is needed")
    params = req.get("params", {})
    resolution = 1024 if int(params.get("resolution", 512)) >= 1024 else 512
    texture_size = int(params.get("textureSize", 2048))
    texture_size = max(512, min(4096, texture_size))

    job.stage("preprocess", None)
    mesh = load_mesh(req["mesh"])
    log(f"Texturing {len(mesh.faces)} triangles at {resolution} (texture {texture_size} px)")

    global _report
    job.stage("texture", 0)
    _report = lambda f: job.stage("texture", f)  # noqa: E731
    _done[0] = 0
    torch.cuda.reset_peak_memory_stats()
    t0 = time.time()
    try:
        with torch.inference_mode():
            textured = pipeline.run(mesh, images[0], seed=int(params.get("seed", 42)), resolution=resolution, texture_size=texture_size)
    finally:
        _report = None
    peak = torch.cuda.max_memory_allocated() / 2**30
    log(f"BENCH trellis2 texture: {time.time() - t0:.1f} s, peak VRAM {peak:.2f} GB, resolution {resolution}, faces {len(mesh.faces)}")
    job.check()
    return textured.export(file_type="glb")


serve(generate)
