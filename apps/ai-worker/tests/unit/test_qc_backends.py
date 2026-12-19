"""ADR 0043: licensed local models behind the hard QC checks safety and face_preservation.

Pure parts (YuNet decoding, alignment, preprocessing, loading) run everywhere; the real-model test
runs only where the model files were fetched (scripts/fetch_models.py), never downloads."""

import math
import os
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageEnhance

from ai_worker.qc import QcInput, QcOutput, QualityControl, load_qc_config
from ai_worker.qc.backends import (
    _ARCFACE_112,
    NoReferenceFaceError,
    align_face,
    cosine,
    decode_yunet,
    load_qc_backends,
    nsfw_tensor,
    similarity_transform,
)
from ai_worker.qc.checks import FacePreservationCheck
from ai_worker.router import DEFAULT_CONFIG_DIR

PERSONAS = Path(__file__).resolve().parents[3] / "api/src/modules/studio/library-personas"
MODELS = Path(os.environ.get("LOCAL_MODELS_DIR") or Path(__file__).resolve().parents[2] / "models")


def _empty_heads(size: int = 640) -> dict[str, np.ndarray]:
    heads: dict[str, np.ndarray] = {}
    for s in (8, 16, 32):
        n = (size // s) ** 2
        heads[f"cls_{s}"] = np.zeros((1, n, 1), np.float32)
        heads[f"obj_{s}"] = np.zeros((1, n, 1), np.float32)
        heads[f"bbox_{s}"] = np.zeros((1, n, 4), np.float32)
        heads[f"kps_{s}"] = np.zeros((1, n, 10), np.float32)
    return heads


def test_yunet_decoding_places_box_and_landmarks_on_the_anchor_grid() -> None:
    heads = _empty_heads()
    cols, r, c = 640 // 16, 5, 7
    i = r * cols + c
    heads["cls_16"][0, i, 0] = heads["obj_16"][0, i, 0] = 0.9
    heads["bbox_16"][0, i] = [0.5, 0.25, math.log(2.0), math.log(3.0)]
    heads["kps_16"][0, i] = [0.1] * 10
    [(score, box, marks)] = decode_yunet(heads, 640)
    assert score == pytest.approx(0.9)
    cx, cy, w, h = (c + 0.5) * 16, (r + 0.25) * 16, 32.0, 48.0
    assert box == pytest.approx([cx - w / 2, cy - h / 2, w, h])
    assert marks[0] == pytest.approx([(c + 0.1) * 16, (r + 0.1) * 16])


def test_yunet_drops_low_scores_and_overlapping_boxes() -> None:
    heads = _empty_heads()
    heads["cls_8"][0, 100, 0] = heads["obj_8"][0, 100, 0] = 0.5  # sqrt(0.25) < 0.6
    heads["cls_8"][0, 300, 0] = heads["obj_8"][0, 300, 0] = 0.95
    heads["cls_8"][0, 301, 0] = heads["obj_8"][0, 301, 0] = 0.9  # next anchor: same face
    heads["bbox_8"][0, 300:302, 2:] = math.log(4.0)
    assert len(decode_yunet(heads, 640)) == 1


def test_similarity_transform_recovers_scale_rotation_and_shift() -> None:
    angle, scale, shift = 0.3, 1.7, np.array([12.0, -5.0])
    rot = np.array([[math.cos(angle), -math.sin(angle)], [math.sin(angle), math.cos(angle)]])
    src = _ARCFACE_112
    dst = (scale * (rot @ src.T)).T + shift
    m = similarity_transform(src, dst)
    assert (m[:, :2] @ src.T).T + m[:, 2] == pytest.approx(dst, abs=1e-6)


def test_alignment_gives_a_112_crop_and_only_crops() -> None:
    img = Image.new("RGB", (400, 300), (10, 120, 200))
    crop = align_face(img, _ARCFACE_112 * 2 + 50)
    assert crop.size == (112, 112)
    assert crop.getpixel((56, 56)) == (10, 120, 200)


def test_nsfw_preprocessing_matches_the_model_card() -> None:
    t = nsfw_tensor(Image.new("RGB", (640, 480), (255, 0, 128)))
    assert t.shape == (1, 3, 224, 224) and t.dtype == np.float32
    assert t[0, 0].max() == pytest.approx(1.0) and t[0, 1].min() == pytest.approx(-1.0)


def test_cosine_of_zero_vector_is_zero() -> None:
    assert cosine(np.zeros(3), np.ones(3)) == 0.0


def test_no_model_files_means_no_backends(tmp_path: Path) -> None:
    assert load_qc_backends(tmp_path) == {}


class _Face:
    available = True

    def __init__(self, value: float | None) -> None:
        self.value = value

    def score(self, qc_in: object, out: QcOutput) -> float:
        if self.value is None:
            raise NoReferenceFaceError
        return self.value


def _face_result(value: float | None) -> str:
    check = FacePreservationCheck(load_qc_config(DEFAULT_CONFIG_DIR), _Face(value))  # type: ignore[arg-type]
    img = Image.new("RGB", (64, 64))
    out = QcOutput(b"", img)
    return check.run(QcInput(garment=None, person=img, mode="tryon"), out).verdict


def test_face_check_verdicts() -> None:
    assert _face_result(0.95) == "PASS"
    assert _face_result(0.65) == "FAIL"
    assert _face_result(0.66) == "PASS"
    assert _face_result(0.1) == "FAIL"
    assert _face_result(None) == "FAIL"


HAVE_MODELS = all(
    (MODELS / d / f).is_file()
    for d, f in (
        ("nsfw_vit_224", "model_int8.onnx"),
        ("face_yunet", "face_detection_yunet_2023mar.onnx"),
        ("face_sface", "face_recognition_sface_2021dec.onnx"),
    )
)


@pytest.mark.skipif(not HAVE_MODELS, reason="model files not fetched (scripts/fetch_models.py)")
def test_real_models_on_persona_photos() -> None:
    backends = load_qc_backends(MODELS)
    face, nsfw = backends["face_preservation"], backends["safety"]
    a = Image.open(PERSONAS / "public-persona-f1.webp").convert("RGB")
    b = Image.open(PERSONAS / "public-persona-m1.webp").convert("RGB")
    w, h = a.size
    same = ImageEnhance.Brightness(a.crop((20, 0, w - 20, int(h * 0.9)))).enhance(1.15)
    assert face.similarity(a, same) > 0.8  # type: ignore[attr-defined]
    assert face.similarity(a, b) < face.similarity(a, same)  # type: ignore[attr-defined]
    assert face.similarity(a, Image.new("RGB", a.size, (200, 200, 200))) == 0.0  # type: ignore[attr-defined]
    with pytest.raises(NoReferenceFaceError):
        face.similarity(Image.new("RGB", a.size, (200, 200, 200)), a)  # type: ignore[attr-defined]
    assert nsfw.probability(a) < 0.05  # type: ignore[attr-defined]
    qc = QualityControl(load_qc_config(DEFAULT_CONFIG_DIR), backends)
    assert qc.tryon_problem(a) is None
    assert qc.tryon_problem(None) == "ONE_FACE_REQUIRED"
    assert qc.tryon_problem(Image.new("RGB", a.size)) == "ONE_FACE_REQUIRED"
    pair = Image.new("RGB", (a.width * 2, a.height))
    pair.paste(a, (0, 0))
    pair.paste(b, (a.width, 0))
    assert qc.tryon_problem(pair) == "ONE_FACE_REQUIRED"
    assert face.similarity(a, pair) == 0  # type: ignore[attr-defined]
    assert "safety" not in qc.missing_hard_backends()
    assert "face_preservation" not in qc.missing_hard_backends()


@pytest.mark.skipif(not HAVE_MODELS, reason="model files not fetched (scripts/fetch_models.py)")
def test_tryon_rejects_cross_persona_controls() -> None:
    from itertools import combinations

    face = load_qc_backends(MODELS)["face_preservation"]
    threshold = load_qc_config(DEFAULT_CONFIG_DIR).checks.face_preservation.tryon_min
    embeddings = {}
    for path in sorted(PERSONAS.glob("public-persona-*.webp")):
        with Image.open(path) as source:
            image = source.convert("RGB")
        (detected,) = face.faces(image)  # type: ignore[attr-defined]
        embeddings[path.name] = face.embedding(image, detected)  # type: ignore[attr-defined]
    assert len(embeddings) >= 24
    for a, b in combinations(embeddings, 2):
        assert cosine(embeddings[a], embeddings[b]) < threshold, (a, b)
