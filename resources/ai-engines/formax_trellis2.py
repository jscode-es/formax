"""
Load-time fixes shared by the ForMax TRELLIS.2 engines (texturing, ADR 0028; image → 3D, ADR 0046).
Applied without touching the upstream files:
- background removal uses rembg/U²-Net instead of RMBG-2.0 (non-commercial license);
- xformers falls back to PyTorch SDPA on GPUs it has no kernels for (e.g. RTX 50);
- DINOv3 from recent transformers gets the attribute names TRELLIS.2 reads.

Import after `sys.path` has the TRELLIS.2 source dir (cwd) and call `install()` once, before
building a pipeline. `local_config()` writes a config next to the upstream one that points at the
local DINOv3, rembg and low_vram (and, for the image pipeline, at checkpoints in other repos).
"""
import json
import os

from formax_protocol import log

_installed = [False]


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

    def __call__(self, image):
        return self._remove(image.convert("RGB"), session=self._session).convert("RGBA")


def install() -> None:
    if _installed[0]:
        return
    _installed[0] = True

    from trellis2.pipelines import rembg as trellis_rembg

    trellis_rembg.FormaxRembg = FormaxRembg

    # xformers ships no attention kernels for the newest GPUs (e.g. RTX 50, compute capability 12.0):
    # when it has none for the inputs, fall back to PyTorch's scaled_dot_product_attention, one block
    # of the block-diagonal mask at a time (the sparse transformer's variable-length sequences).
    import torch
    import torch.nn.functional as F
    import xformers.ops as xops

    mea = xops.memory_efficient_attention
    use_sdpa = [False]

    def sdpa(q, k, v, scale=None):
        # [B, L, H, C] -> [B, H, L, C] and back
        o = F.scaled_dot_product_attention(q.transpose(1, 2), k.transpose(1, 2), v.transpose(1, 2), scale=scale)
        return o.transpose(1, 2)

    def mea_compat(query, key, value, attn_bias=None, p=0.0, scale=None, **kwargs):
        if not use_sdpa[0]:
            try:
                return mea(query, key, value, attn_bias=attn_bias, p=p, scale=scale, **kwargs)
            except NotImplementedError as exc:
                log(f"xformers has no kernel for this GPU, using PyTorch SDPA: {str(exc).splitlines()[0]}")
                use_sdpa[0] = True
        if attn_bias is None:
            return sdpa(query, key, value, scale)
        qs = attn_bias.q_seqinfo.seqstart_py
        ks = attn_bias.k_seqinfo.seqstart_py
        out = torch.empty(query.shape[:-1] + (value.shape[-1],), dtype=query.dtype, device=query.device)
        for i in range(len(qs) - 1):
            out[:, qs[i]:qs[i + 1]] = sdpa(query[:, qs[i]:qs[i + 1]], key[:, ks[i]:ks[i + 1]], value[:, ks[i]:ks[i + 1]], scale)
        return out

    xops.memory_efficient_attention = mea_compat

    # DINOv3 in recent transformers keeps its blocks under another attribute ("layers", or
    # "encoder.layer") than the "layer" TRELLIS.2 reads: give it the attribute it expects.
    from trellis2.modules import image_feature_extractor as ife

    dino_init = ife.DinoV3FeatureExtractor.__init__

    def dino_init_compat(self, *a, **kw):
        dino_init(self, *a, **kw)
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

    ife.DinoV3FeatureExtractor.__init__ = dino_init_compat


def local_config(model_path: str, upstream: str, local: str, dino_path: str, weights_dir: str = "") -> str:
    """Writes `local` next to `upstream` in model_path and returns its name.

    Checkpoints that live in another repo ("microsoft/TRELLIS-image-large/ckpts/…") are pointed at
    their local copy under weights_dir: the upstream loader would ask the Hub for them, and the
    engines run offline.
    """
    with open(os.path.join(model_path, upstream), "r", encoding="utf-8") as f:
        config = json.load(f)
    a = config["args"]
    a["image_cond_model"]["args"]["model_name"] = dino_path
    a["rembg_model"] = {"name": "FormaxRembg", "args": {}}
    a["low_vram"] = True
    for name, ref in list(a.get("models", {}).items()):
        if os.path.exists(os.path.join(model_path, f"{ref}.json")):
            continue
        parts = ref.split("/")
        candidate = os.path.join(weights_dir, *parts) if weights_dir and len(parts) >= 3 else ""
        if candidate and os.path.exists(f"{candidate}.json") and os.path.exists(f"{candidate}.safetensors"):
            a["models"][name] = candidate
        else:
            log(f"TRELLIS.2: checkpoint '{name}' ({ref}) is not on disk; the model install may be incomplete")
    with open(os.path.join(model_path, local), "w", encoding="utf-8") as f:
        json.dump(config, f)
    return local

def fix_texture_coverage(material) -> int:
    """
    Repairs the PBR textures o_voxel.postprocess.to_glb bakes. It samples the sparse voxel attributes
    trilinearly, and empty voxels count as zeros: texels near the edge of the occupied shell come out
    darker, and texels outside it black (the black speckles on ForMax Shape Max 2 models). Alpha
    takes the same weight (the models are opaque), so the colour is divided by it, and texels with
    almost no weight are inpainted from their neighbours. Returns how many were inpainted.
    """
    import cv2
    import numpy as np
    from PIL import Image

    rgba = np.asarray(material.baseColorTexture.convert("RGBA")).astype(np.float32)
    weight = rgba[..., 3:4] / 255.0
    # Below half weight the division only amplifies noise (white speckles): those are inpainted.
    hole = (weight[..., 0] < 0.5).astype(np.uint8)
    scale = 1.0 / np.maximum(weight, 0.5)
    rgb = np.clip(rgba[..., :3] * scale, 0, 255).astype(np.uint8)
    mr_image = material.metallicRoughnessTexture
    mr = np.clip(np.asarray(mr_image.convert("RGB")).astype(np.float32) * scale, 0, 255).astype(np.uint8) if mr_image is not None else None
    if hole.any():
        rgb = cv2.inpaint(rgb, hole, 3, cv2.INPAINT_TELEA)
        if mr is not None:
            mr = cv2.inpaint(mr, hole, 1, cv2.INPAINT_TELEA)
    material.baseColorTexture = Image.fromarray(np.concatenate([rgb, np.full_like(rgb[..., :1], 255)], axis=-1), "RGBA")
    if mr is not None:
        material.metallicRoughnessTexture = Image.fromarray(mr, "RGB")
    return int(hole.sum())
