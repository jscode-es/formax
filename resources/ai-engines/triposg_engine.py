"""
ForMax managed engine for TripoSG (VAST-AI, MIT): image → 3D shape, ~8 GB of VRAM.
Runs inside the model's venv with cwd = TripoSG source dir.

License-clean on purpose (ADR 0025):
  - the background is removed with rembg (U^2-Net, Apache-2.0), not RMBG-1.4 (non-commercial);
  - the mesh is extracted with marching cubes (scikit-image) instead of the `diso` CUDA
    extension, which needs a compiler on Windows (use_flash_decoder=False).
Real progress: one step per denoising step (callback_on_step_end). Geometry only (no texture):
the app textures it afterwards if the user asks.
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


def generate(job):
    p = job.request["params"]
    if job.request.get("mode") == "text":
        raise ValueError("TripoSG generates from images: use the single-image tab")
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

    def on_step(_pipe, i, _t, kwargs):
        job.stage("latent", (i + 1) / steps)
        return kwargs

    with torch.inference_mode():
        out = pipe(
            image=image,
            generator=torch.Generator(device=pipe.device).manual_seed(int(p["seed"])),
            num_inference_steps=steps,
            guidance_scale=float(p["guidance"]) or 7.0,
            use_flash_decoder=False,
            callback_on_step_end=on_step,
        ).samples[0]

    job.stage("mesh", None)
    mesh = trimesh.Trimesh(out[0].astype(np.float32), np.ascontiguousarray(out[1]))
    mesh = simplify(mesh, int(p.get("faceCount", 0)))
    return mesh.export(file_type="glb")


serve(generate)
