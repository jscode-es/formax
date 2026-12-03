"""
ForMax managed engine for Hunyuan3D-2 Paint (texture an existing mesh).
Runs inside the model's venv with cwd = Hunyuan3D-2 source dir; weights resolve
from $HY3DGEN_MODELS (prefetched by the app).

Input: task "texture" with the mesh as GLB + one reference image.
Output: the same mesh with UVs and a baked texture, as GLB.
The paint pipeline exposes no per-step hook: stage progress is unknown (null).
"""
import argparse
import base64
import inspect
from io import BytesIO

from formax_protocol import log, serve

parser = argparse.ArgumentParser()
parser.add_argument("--model_path", default="tencent/Hunyuan3D-2")
parser.add_argument("--subfolder", default="hunyuan3d-paint-v2-0-turbo")
args = parser.parse_args()

import torch  # noqa: E402
import trimesh  # noqa: E402
from hy3dgen.rembg import BackgroundRemover  # noqa: E402
from hy3dgen.texgen import Hunyuan3DPaintPipeline  # noqa: E402

log(f"Loading {args.model_path} ({args.subfolder})")
_kwargs = {}
if "subfolder" in inspect.signature(Hunyuan3DPaintPipeline.from_pretrained).parameters:
    _kwargs["subfolder"] = args.subfolder
else:
    log("Paint pipeline has no subfolder option: using its default model")
pipeline = Hunyuan3DPaintPipeline.from_pretrained(args.model_path, **_kwargs)
rembg = BackgroundRemover()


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

    job.stage("preprocess", None)
    mesh = load_mesh(req["mesh"])
    image = images[0]
    # Remove the background of opaque photos (the painter expects an isolated object).
    if image.getextrema()[3][0] == 255:
        image = rembg(image.convert("RGB"))
    torch.manual_seed(int(req["params"].get("seed", 0)))

    job.stage("texture", None)
    with torch.inference_mode():
        textured = pipeline(mesh, image=image)
    job.check()
    return textured.export(file_type="glb")


serve(generate)
