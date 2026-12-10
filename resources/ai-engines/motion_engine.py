"""
ForMax managed engine for ForMax Motion Text = HY-Motion 1.0 Lite (Tencent; ADR 0045): text →
3D human motion. Runs inside the model's venv with cwd = the HY-Motion source folder.

  task "motion"  { prompt, params: { seconds, seed } } → JSON
                 { "fps": 30, "joints": 52, "keypoints": [frame][joint][x, y, z] }
                 SMPL-H joints in metres, Y up, the actor facing +Z (the app maps them onto the
                 selected armature, geometry/rig/smplh.ts).

Low-memory mode (--text_on_cpu, the default): HY-Motion encodes the prompt with Qwen3-8B and CLIP
(~17 GB in bf16). They stay in system memory and run on the CPU, with each prompt's encoding kept
for the next takes, so only the motion network (0.46B) uses the GPU. The prompt rewriter (another
LLM) is off: durations come from the app.

The text encoders are read from ckpts/ (USE_HF_MODELS=0): the app links its weight folders there.
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from formax_protocol import log, serve  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--model_dir", required=True, help="folder with config.yml and latest.ckpt")
parser.add_argument("--qwen_dir", required=True)
parser.add_argument("--clip_dir", required=True)
parser.add_argument("--device", default="cuda")
parser.add_argument("--text_on_cpu", type=int, default=1)
args = parser.parse_args()

SRC = os.getcwd()
if SRC not in sys.path:
    sys.path.insert(0, SRC)


def link(target: str, link_path: str) -> None:
    """ckpts/<name> → the app's weight folder (a junction on Windows: no admin rights needed)."""
    if os.path.exists(link_path):
        return
    os.makedirs(os.path.dirname(link_path), exist_ok=True)
    if os.name == "nt":
        import _winapi

        _winapi.CreateJunction(target, link_path)
    else:
        os.symlink(target, link_path, target_is_directory=True)


link(args.qwen_dir, os.path.join(SRC, "ckpts", "Qwen3-8B"))
link(args.clip_dir, os.path.join(SRC, "ckpts", "clip-vit-large-patch14"))
os.environ["USE_HF_MODELS"] = "0"

import numpy as np  # noqa: E402
import torch  # noqa: E402

DEVICE = args.device if args.device != "cuda" or torch.cuda.is_available() else "cpu"


def keep_text_encoder_on_cpu() -> None:
    """The encoder ignores moves (pipeline.to() reaches it through _apply) and caches its results."""
    from hymotion.network.text_encoders import text_encoder as te

    cls = te.HYTextModel
    orig_encode = cls.encode
    cache = {}

    def _apply(self, fn, *a, **kw):  # stays on the CPU, in the dtype it was loaded with
        return self

    def encode(self, text):
        key = tuple(text)
        hit = cache.get(key)
        if hit is None:
            with torch.inference_mode():
                hit = tuple(t.cpu() if torch.is_tensor(t) else t for t in orig_encode(self, text))
            cache.clear()  # one prompt at a time is enough: new seeds reuse it
            cache[key] = hit
        return tuple(t.to(DEVICE) if torch.is_tensor(t) else t for t in hit)

    cls._apply = _apply
    cls.encode = encode
    log("Low-memory mode: the text encoders run on the CPU")


if args.text_on_cpu and DEVICE != "cpu":
    try:
        keep_text_encoder_on_cpu()
    except Exception as exc:  # noqa: BLE001 — without it, the whole model goes to the GPU
        log(f"Low-memory mode unavailable: {type(exc).__name__}: {exc}")

runtime = None


def load_runtime():
    global runtime
    if runtime is None:
        from hymotion.utils.t2m_runtime import T2MRuntime

        log(f"Loading HY-Motion from {args.model_dir}")
        runtime = T2MRuntime(
            config_path=os.path.join(args.model_dir, "config.yml"),
            ckpt_name=os.path.join(args.model_dir, "latest.ckpt"),
            device_ids=[0] if DEVICE == "cuda" else None,
            force_cpu=DEVICE == "cpu",
            disable_prompt_engineering=True,
        )
    return runtime


def find_keypoints(obj, depth=0):
    """The first array shaped (…, frames, joints, 3) with an SMPL/SMPL-H joint count."""
    if depth > 6 or obj is None:
        return None
    if torch.is_tensor(obj):
        obj = obj.detach().float().cpu().numpy()
    if isinstance(obj, np.ndarray):
        if obj.ndim >= 3 and obj.shape[-1] == 3 and obj.shape[-2] in (22, 24, 52):
            while obj.ndim > 3:
                obj = obj[0]
            return obj
        return None
    if isinstance(obj, dict):
        # Prefer the names a keypoint array usually has.
        keys = sorted(obj.keys(), key=lambda k: 0 if any(w in str(k).lower() for w in ("keypoint", "joint", "kp")) else 1)
        for k in keys:
            found = find_keypoints(obj[k], depth + 1)
            if found is not None:
                return found
    if isinstance(obj, (list, tuple)):
        for item in obj:
            found = find_keypoints(item, depth + 1)
            if found is not None:
                return found
    return None


def find_fps(obj, depth=0):
    if depth > 6:
        return None
    if isinstance(obj, dict):
        for k, v in obj.items():
            if str(k).lower() in ("fps", "framerate", "frame_rate") and isinstance(v, (int, float)) and 0 < v < 1000:
                return float(v)
            found = find_fps(v, depth + 1)
            if found:
                return found
    if isinstance(obj, (list, tuple)):
        for item in obj:
            found = find_fps(item, depth + 1)
            if found:
                return found
    return None


def generate(job):
    req = job.request
    if req.get("task") != "motion":
        raise ValueError(f"This model makes motion from text (task {req.get('task')!r})")
    prompt = (req.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Describe the motion")
    params = req.get("params") or {}
    seconds = max(0.5, min(12.0, float(params.get("seconds", 4))))
    seed = int(params.get("seed", 42))
    job.stage("preprocess", None)
    rt = load_runtime()
    job.check()
    job.stage("latent", None)
    _html, _files, output = rt.generate_motion(prompt[:600], str(seed), seconds, 5.0, output_format="dict")
    keypoints = find_keypoints(output)
    if keypoints is None:
        raise ValueError("HY-Motion returned no joint positions")
    fps = find_fps(output) or 30.0
    log(f"HY-Motion: {keypoints.shape[0]} frames, {keypoints.shape[1]} joints at {fps:g} fps")
    return json.dumps({"fps": fps, "joints": int(keypoints.shape[1]), "keypoints": np.round(keypoints, 5).tolist()}).encode("utf-8")


serve(generate)
