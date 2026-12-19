"""Local QC models (ADR 0043): ONNX on CPU, files from config/local_models.yaml.

- safety: Falconsai NSFW classifier (ViT, Apache-2.0), score = P(nsfw).
- face_preservation: YuNet detector (MIT) + SFace recogniser (Apache-2.0), score = cosine
  similarity of the reference face and the output face, after the standard 5-point alignment.

A missing file leaves the check's backend Unavailable (the check answers SKIPPED and production
refuses to start while it is a hard check, Decision Q89). Nothing here changes an image: the face
is only measured, never edited (CLAUDE.md, prohibitions).
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any

import numpy as np
from PIL import Image

if TYPE_CHECKING:
    from ai_worker.qc.checks import QcInput, QcOutput, ScoreBackend

NSFW_DIR = "nsfw_vit_224"
NSFW_FILE = "model_int8.onnx"
YUNET_DIR = "face_yunet"
YUNET_FILE = "face_detection_yunet_2023mar.onnx"
SFACE_DIR = "face_sface"
SFACE_FILE = "face_recognition_sface_2021dec.onnx"

# ArcFace 5-point template for a 112x112 crop (eye, eye, nose, mouth corner, mouth corner).
_ARCFACE_112 = np.array(
    [
        [38.2946, 51.6963],
        [73.5318, 51.4943],
        [56.0252, 71.7366],
        [41.5493, 92.3655],
        [70.7299, 92.2041],
    ],
    dtype=np.float64,
)
_YUNET_SIZE = 640
_YUNET_MIN_SCORE = 0.6


class NoReferenceFaceError(Exception):
    """The reference (person) image has no detectable face: there is nothing to preserve."""


def _session(path: Path) -> Any:
    import onnxruntime as ort  # imported lazily: tests without model files never load it

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.log_severity_level = 3
    return ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])


def _softmax(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - x.max(axis=-1, keepdims=True))
    return e / e.sum(axis=-1, keepdims=True)


def nsfw_tensor(image: Image.Image) -> np.ndarray:
    """ViT preprocessing of the model card: 224x224 bilinear, /255, (x - 0.5) / 0.5, NCHW."""
    rgb = image.convert("RGB").resize((224, 224), Image.Resampling.BILINEAR)
    arr = np.asarray(rgb, dtype=np.float32) / 255.0
    arr = (arr - 0.5) / 0.5
    return arr.transpose(2, 0, 1)[None, ...]


class NsfwBackend:
    available = True

    def __init__(self, model: Path) -> None:
        self._sess = _session(model)

    def probability(self, image: Image.Image) -> float:
        logits = self._sess.run(["logits"], {"pixel_values": nsfw_tensor(image)})[0]
        return float(_softmax(np.asarray(logits, dtype=np.float64))[0, 1])

    def score(self, qc_in: QcInput, out: QcOutput) -> float:
        if out.image is None:  # the check scores decodable outputs only
            raise ValueError("no output image")
        return self.probability(out.image)


@dataclass(frozen=True)
class Face:
    box: tuple[float, float, float, float]  # x, y, w, h in source pixels
    landmarks: np.ndarray  # (5, 2) in source pixels
    score: float


def _letterbox(image: Image.Image, size: int) -> tuple[np.ndarray, float]:
    """Scales the long side to `size`, pads right/bottom; returns a BGR 0..255 NCHW tensor."""
    rgb = image.convert("RGB")
    scale = size / max(rgb.size)
    w, h = max(1, round(rgb.width * scale)), max(1, round(rgb.height * scale))
    canvas = Image.new("RGB", (size, size))
    canvas.paste(rgb.resize((w, h), Image.Resampling.BILINEAR), (0, 0))
    arr = np.asarray(canvas, dtype=np.float32)[:, :, ::-1]  # RGB → BGR
    return np.ascontiguousarray(arr.transpose(2, 0, 1)[None, ...]), scale


def decode_yunet(
    outputs: dict[str, np.ndarray], size: int, min_score: float = _YUNET_MIN_SCORE
) -> list[tuple[float, np.ndarray, np.ndarray]]:
    """YuNet 2023mar heads → (score, box xywh, landmarks 5x2) in model-input pixels."""
    found: list[tuple[float, np.ndarray, np.ndarray]] = []
    for stride in (8, 16, 32):
        cols = size // stride
        cls = np.clip(outputs[f"cls_{stride}"][0, :, 0], 0, 1)
        obj = np.clip(outputs[f"obj_{stride}"][0, :, 0], 0, 1)
        scores = np.sqrt(cls * obj)
        for i in np.flatnonzero(scores >= min_score):
            r, c = divmod(int(i), cols)
            b = outputs[f"bbox_{stride}"][0, i]
            cx, cy = (c + b[0]) * stride, (r + b[1]) * stride
            w, h = float(np.exp(b[2]) * stride), float(np.exp(b[3]) * stride)
            k = outputs[f"kps_{stride}"][0, i].reshape(5, 2)
            marks = np.stack([(k[:, 0] + c) * stride, (k[:, 1] + r) * stride], axis=1)
            found.append((float(scores[i]), np.array([cx - w / 2, cy - h / 2, w, h]), marks))
    return _nms(found)


def _iou(a: np.ndarray, b: np.ndarray) -> float:
    x1, y1 = max(a[0], b[0]), max(a[1], b[1])
    x2, y2 = min(a[0] + a[2], b[0] + b[2]), min(a[1] + a[3], b[1] + b[3])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    union = a[2] * a[3] + b[2] * b[3] - inter
    return float(inter / union) if union > 0 else 0.0


def _nms(
    found: list[tuple[float, np.ndarray, np.ndarray]], iou: float = 0.3
) -> list[tuple[float, np.ndarray, np.ndarray]]:
    kept: list[tuple[float, np.ndarray, np.ndarray]] = []
    for item in sorted(found, key=lambda f: f[0], reverse=True):
        if all(_iou(item[1], k[1]) < iou for k in kept):
            kept.append(item)
    return kept


def similarity_transform(src: np.ndarray, dst: np.ndarray) -> np.ndarray:
    """Least-squares similarity (Umeyama) mapping src points onto dst: a 2x3 matrix."""
    n = src.shape[0]
    mu_s, mu_d = src.mean(axis=0), dst.mean(axis=0)
    s, d = src - mu_s, dst - mu_d
    cov = d.T @ s / n
    u, sig, vt = np.linalg.svd(cov)
    sign = np.eye(2)
    if np.linalg.det(u) * np.linalg.det(vt) < 0:
        sign[1, 1] = -1
    rot = u @ sign @ vt
    var = (s**2).sum() / n
    scale = float(np.trace(np.diag(sig) @ sign) / var) if var > 0 else 1.0
    t = mu_d - scale * rot @ mu_s
    return np.hstack([scale * rot, t[:, None]])


def align_face(image: Image.Image, landmarks: np.ndarray) -> Image.Image:
    """112x112 crop aligned to the ArcFace template (the face is only cropped, never altered)."""
    m = similarity_transform(landmarks.astype(np.float64), _ARCFACE_112)
    inv = np.linalg.inv(np.vstack([m, [0.0, 0.0, 1.0]]))[:2]  # output → source, for PIL
    return image.convert("RGB").transform(
        (112, 112), Image.Transform.AFFINE, tuple(inv.flatten()), Image.Resampling.BILINEAR
    )


def cosine(a: np.ndarray, b: np.ndarray) -> float:
    na, nb = np.linalg.norm(a), np.linalg.norm(b)
    return float(a @ b / (na * nb)) if na > 0 and nb > 0 else 0.0


class FaceBackend:
    available = True

    def __init__(self, detector: Path, recogniser: Path) -> None:
        self._det = _session(detector)
        self._rec = _session(recogniser)
        self._det_outputs = [o.name for o in self._det.get_outputs()]

    def faces(self, image: Image.Image) -> list[Face]:
        tensor, scale = _letterbox(image, _YUNET_SIZE)
        values = self._det.run(self._det_outputs, {"input": tensor})
        faces = decode_yunet(dict(zip(self._det_outputs, values, strict=True)), _YUNET_SIZE)
        return [
            Face(tuple(float(v) for v in box / scale), marks / scale, score)  # type: ignore[arg-type]
            for score, box, marks in faces
        ]

    def largest_face(self, image: Image.Image) -> Face | None:
        return max(self.faces(image), key=lambda f: f.box[2] * f.box[3], default=None)

    def embedding(self, image: Image.Image, face: Face) -> np.ndarray:
        crop = np.asarray(
            align_face(image, face.landmarks), dtype=np.float32
        )  # RGB, as SFace expects
        blob = np.ascontiguousarray(crop.transpose(2, 0, 1)[None, ...])
        return np.asarray(self._rec.run(["fc1"], {"data": blob})[0][0], dtype=np.float64)

    def similarity(self, reference: Image.Image, output: Image.Image) -> float:
        refs = self.faces(reference)
        if not refs:
            raise NoReferenceFaceError
        outputs = self.faces(output)
        if len(refs) != 1 or len(outputs) != 1:
            return 0.0
        ref, got = refs[0], outputs[0]
        return cosine(self.embedding(reference, ref), self.embedding(output, got))

    def score(self, qc_in: QcInput, out: QcOutput) -> float:
        if qc_in.person is None or out.image is None:  # the check runs only with both
            raise ValueError("no person or output image")
        return self.similarity(qc_in.person, out.image)


def load_qc_backends(models_dir: Path) -> dict[str, ScoreBackend]:
    """The backends whose files are present; the rest stay Unavailable."""
    backends: dict[str, ScoreBackend] = {}
    nsfw = models_dir / NSFW_DIR / NSFW_FILE
    if nsfw.is_file():
        backends["safety"] = NsfwBackend(nsfw)
    det, rec = models_dir / YUNET_DIR / YUNET_FILE, models_dir / SFACE_DIR / SFACE_FILE
    if det.is_file() and rec.is_file():
        face = FaceBackend(det, rec)
        backends["face_preservation"] = face
        # The colour check finds the garment band below the face (qc/color.py BANDS).
        backends["color_delta_e"] = face
    return backends
