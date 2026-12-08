"""
ForMax managed engine for motion from video (B12.3, ADR 0040): video file -> JSON of body joints.

Per frame, YOLOX finds the people and RTMW3D (rtmlib, ONNX) estimates 133 whole-body keypoints
of the largest one, with a root-relative depth. The engine keeps the joints the app retargets
(hips, knees, ankles, toes, shoulders, elbows, wrists, hands, neck, head, nose), turns them into
the actor's own axes in metres (+X to the actor's left, +Y up, +Z towards the camera), smooths
them over time and returns them as JSON. Joints seen with a low score are left out of a frame.

Real progress: one step per decoded frame, reported as "preprocess"; cancelling is checked at
every frame. Runs inside the model's venv with cwd = an empty working folder.
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from formax_protocol import log, serve  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--det", required=True)
parser.add_argument("--pose", required=True)
parser.add_argument("--device", default="cuda")
args = parser.parse_args()

# torch first: its CUDA and cuDNN libraries are the ones onnxruntime-gpu loads on Windows.
try:
    import torch  # noqa: F401
except Exception:  # noqa: BLE001
    pass
import numpy as np  # noqa: E402
import onnxruntime as ort  # noqa: E402

if hasattr(ort, "preload_dlls"):
    try:
        ort.preload_dlls()
    except Exception as exc:  # noqa: BLE001
        log(f"onnxruntime could not preload the CUDA libraries: {exc}")
import cv2  # noqa: E402
from rtmlib import YOLOX, RTMPose3d  # noqa: E402

device = "cuda" if args.device == "cuda" and "CUDAExecutionProvider" in ort.get_available_providers() else "cpu"
log(f"Loading the person detector and RTMW3D on {device}")
detector = YOLOX(args.det, model_input_size=(640, 640), det_mode="multiclass", score_thr=0.5, backend="onnxruntime", device=device)
estimator = RTMPose3d(args.pose, model_input_size=(288, 384), backend="onnxruntime", device=device)

# COCO-WholeBody indices (person's left/right): body 0-16, feet 17-22, left hand 91-111, right hand 112-132.
JOINTS = {
    "nose": [0], "head": [3, 4], "neck": [5, 6], "pelvis": [11, 12],
    "hipL": [11], "kneeL": [13], "ankleL": [15], "toeL": [17],
    "hipR": [12], "kneeR": [14], "ankleR": [16], "toeR": [20],
    "shoulderL": [5], "elbowL": [7], "wristL": [9], "handL": [100],
    "shoulderR": [6], "elbowR": [8], "wristR": [10], "handR": [121],
}
MIN_SCORE = 0.3
TORSO_METRES = 0.5  # shoulder line to hip line of an adult, the scale for the image coordinates
SMOOTH = 2  # frames on each side of the moving average


def biggest_person(frame):
    boxes, classes = detector(frame)
    people = [b for b, c in zip(boxes, classes) if int(c) == 0]
    if not people:
        return None
    return max(people, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))


def smooth(series: np.ndarray) -> np.ndarray:
    """Centred moving average over frames, ignoring missing values (NaN); missing stays missing."""
    import warnings

    out = np.full_like(series, np.nan)
    n = series.shape[0]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", category=RuntimeWarning)  # all-NaN windows
        for i in range(n):
            mean = np.nanmean(series[max(0, i - SMOOTH): min(n, i + SMOOTH + 1)], axis=0)
            seen = ~np.isnan(series[i, :, 0])
            out[i, seen] = mean[seen]
    return out


def generate(job):
    req = job.request
    if req.get("task") != "pose":
        raise ValueError("This engine only reads motion from video")
    path = str(req.get("video") or "")
    if not os.path.isfile(path):
        raise ValueError("The video file cannot be read")
    max_seconds = float(req.get("params", {}).get("maxSeconds", 30))
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        raise ValueError("The video format is not supported")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    limit = int(round(fps * max_seconds))
    count = min(total, limit) if total > 0 else limit
    names = list(JOINTS)
    xy = np.full((count, len(names), 2), np.nan, dtype=np.float32)
    z = np.full((count, len(names)), np.nan, dtype=np.float32)
    used = 0
    job.stage("preprocess", 0.0)
    for i in range(count):
        ok, frame = cap.read()
        if not ok:
            break
        used = i + 1
        box = biggest_person(frame)
        if box is not None:
            k3d, scores, _simcc, k2d = estimator(frame, bboxes=[box])
            for j, name in enumerate(names):
                idx = JOINTS[name]
                if min(float(scores[0][k]) for k in idx) < MIN_SCORE:
                    continue
                xy[i, j] = np.mean([k2d[0][k] for k in idx], axis=0)
                z[i, j] = np.mean([k3d[0][k][2] for k in idx])
        job.stage("preprocess", used / max(1, count))
    cap.release()
    xy, z = xy[:used], z[:used]
    if used == 0 or np.all(np.isnan(xy[..., 0])):
        raise ValueError("No person was found in the video")

    col = {n: j for j, n in enumerate(names)}
    # Pixels per metre from the median torso (shoulder line to hip line) over the clip.
    torso = np.linalg.norm(xy[:, col["neck"]] - xy[:, col["pelvis"]], axis=-1)
    torso = torso[~np.isnan(torso)]
    ppm = float(np.median(torso)) / TORSO_METRES if torso.size else 300.0
    # Depth sign: the nose is in front of the ears.
    front = z[:, col["nose"]] - z[:, col["head"]]
    front = front[~np.isnan(front)]
    zsign = 1.0 if not front.size or float(np.median(front)) > 0 else -1.0
    # Image x grows to the right: the actor's left when facing the camera; y grows down.
    origin = np.nanmean(xy[:, col["pelvis"]], axis=0)
    pos = np.stack([(xy[..., 0] - origin[0]) / ppm, -(xy[..., 1] - origin[1]) / ppm, zsign * z], axis=-1)
    # Depth is root-relative: lift it onto the pelvis' own (zero) depth so the body stays together.
    pos[..., 2] -= np.nan_to_num(pos[:, col["pelvis"]:col["pelvis"] + 1, 2])
    pos = smooth(pos)

    frames = []
    for i in range(used):
        f = {}
        for j, name in enumerate(names):
            if not np.isnan(pos[i, j, 0]):
                f[name] = [round(float(v), 4) for v in pos[i, j]]
        frames.append(f)
    log(f"Motion from video: {used} frames at {fps:.2f} fps, depth sign {zsign:+.0f}, {ppm:.0f} px/m")
    return json.dumps({"fps": fps, "frames": frames}).encode("utf-8")


serve(generate)
