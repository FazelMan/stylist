"""Image embeddings and garment regions for visual search (M2.2, ADR 0021).

Every model call of the worker goes through `ai_worker.router` (CLAUDE.md rule 1): SigLIP runs
in-process on CPU (ONNX Runtime) from the files of config/local_models.yaml. Tests and development
without the files use `FakeEmbedder`, which keeps near-identical images close.

Vectors are L2-normalized float32: cosine similarity = dot product, the space of the OpenSearch
`imageVector` field.
"""

from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import numpy as np
from PIL import Image

SIGLIP_MODEL_ID = "siglip_base_224@4649052"
FAKE_MODEL_ID = "fake-embedder-1"
DIMENSION = 768
_SIZE = 224
LABELS_FILE = Path(__file__).with_name("siglip_labels.npz")


class ImageEmbedder(Protocol):
    model_id: str

    def embed(self, images: list[Image.Image]) -> np.ndarray:
        """(n, DIMENSION) L2-normalized float32."""
        ...


def square(img: Image.Image, fill: tuple[int, int, int] = (255, 255, 255)) -> Image.Image:
    """Pads to a square on white (product photos are mostly on light backgrounds) so the
    garment keeps its shape; the same for catalog images and buyer queries."""
    img = img.convert("RGB")
    w, h = img.size
    side = max(w, h)
    canvas = Image.new("RGB", (side, side), fill)
    canvas.paste(img, ((side - w) // 2, (side - h) // 2))
    return canvas


def _normalize(v: np.ndarray) -> np.ndarray:
    v = v.astype(np.float32)
    norms = np.linalg.norm(v, axis=1, keepdims=True)
    return v / np.maximum(norms, 1e-12)


def pixel_values(images: list[Image.Image]) -> np.ndarray:
    """SigLIP preprocessing (preprocessor_config.json): bicubic 224x224, scale 1/255, mean and std
    0.5 → values in [-1, 1], NCHW."""
    batch = [
        np.asarray(square(i).resize((_SIZE, _SIZE), Image.Resampling.BICUBIC), dtype=np.float32)
        for i in images
    ]
    x = (np.stack(batch) / 255.0 - 0.5) / 0.5
    return x.transpose(0, 3, 1, 2).astype(np.float32)


class SiglipEmbedder:
    model_id = SIGLIP_MODEL_ID

    def __init__(self, vision_model: Path, threads: int = 2) -> None:
        import onnxruntime as ort  # imported here: tests without the model never load it

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = threads
        opts.inter_op_num_threads = 1
        self._session = ort.InferenceSession(
            str(vision_model), opts, providers=["CPUExecutionProvider"]
        )

    def embed(self, images: list[Image.Image]) -> np.ndarray:
        if not images:
            return np.zeros((0, DIMENSION), dtype=np.float32)
        out = self._session.run(["pooler_output"], {"pixel_values": pixel_values(images)})[0]
        return _normalize(np.asarray(out))


class FakeEmbedder:
    """Deterministic stand-in (tests, CI, development without the model files): a 12x12 color
    thumbnail projected by a fixed random matrix. Near-identical images stay near; no network."""

    model_id = FAKE_MODEL_ID

    def __init__(self) -> None:
        rng = np.random.default_rng(20261207)
        self._proj = rng.standard_normal((12 * 12 * 3, DIMENSION)).astype(np.float32)

    def embed(self, images: list[Image.Image]) -> np.ndarray:
        if not images:
            return np.zeros((0, DIMENSION), dtype=np.float32)
        thumbs = np.stack(
            [
                np.asarray(
                    square(i).resize((12, 12), Image.Resampling.BILINEAR), np.float32
                ).reshape(-1)
                / 255.0
                - 0.5
                for i in images
            ]
        )
        return _normalize(thumbs @ self._proj)


@dataclass(frozen=True)
class Labels:
    """Text vectors of the garment prompts (scripts/build_labels.py), with the category each
    one stands for; `none` prompts (face, background, shoes…) mark regions without a garment."""

    names: list[str]
    categories: list[str]
    vectors: np.ndarray  # (L, DIMENSION), normalized
    model_id: str


def load_labels(path: Path = LABELS_FILE) -> Labels | None:
    if not path.exists():
        return None
    data = np.load(path, allow_pickle=False)
    return Labels(
        names=[str(x) for x in data["names"]],
        categories=[str(x) for x in data["categories"]],
        vectors=_normalize(data["vectors"]),
        model_id=str(data["model_id"]),
    )


@dataclass(frozen=True)
class Garment:
    """One garment found in a buyer's image: normalized box (x0, y0, x1, y1), the taxonomy
    category it looks like, how sure the label is, and the crop's vector."""

    box: tuple[float, float, float, float]
    category: str
    confidence: float
    vector: np.ndarray


# [پیکربندی] Regions tried on every image: whole, upper and lower part (a person's top and bottom).
REGIONS: dict[str, tuple[float, float, float, float]] = {
    "full": (0.0, 0.0, 1.0, 1.0),
    "upper": (0.0, 0.08, 1.0, 0.6),
    "lower": (0.0, 0.45, 1.0, 1.0),
}
# [پیکربندی] A region shows a garment when the garment prompts together hold at least this softmax
# share (SigLIP cosine x 100) against the "none" prompts… Tuned on the odd half of the M2.2 test
# set (scripts/visual_recall.py --sweep): 0.05 / 0.2 found the true category in 87% of buyer
# photos against 66% with 0.3 / 0.35.
MIN_PRESENCE = 0.05
# …and its best garment holds at least this share among the garment prompts.
MIN_LABEL_SHARE = 0.2
# [پیکربندی] The whole image this sure of one garment is a single-garment (product) photo.
SINGLE_GARMENT_SHARE = 0.5


def _crop(img: Image.Image, box: tuple[float, float, float, float]) -> Image.Image:
    w, h = img.size
    return img.crop((round(box[0] * w), round(box[1] * h), round(box[2] * w), round(box[3] * h)))


def find_garments(
    img: Image.Image,
    embedder: ImageEmbedder,
    labels: Labels | None,
    limit: int = 3,
    min_presence: float | None = None,
    min_label_share: float | None = None,
) -> list[Garment]:
    """Garments in a buyer's photo or screenshot, most certain first. Without labels (Fake
    embedder) the whole image is one garment of unknown category."""
    img = img.convert("RGB")
    boxes = list(REGIONS.values())
    vectors = embedder.embed([_crop(img, b) for b in boxes])
    if labels is None or labels.model_id != embedder.model_id:
        return [Garment(box=boxes[0], category="", confidence=1.0, vector=vectors[0])]
    presence_floor = MIN_PRESENCE if min_presence is None else min_presence
    share_floor = MIN_LABEL_SHARE if min_label_share is None else min_label_share
    found: list[Garment] = []
    for i, (box, vec) in enumerate(zip(boxes, vectors, strict=True)):
        logits = labels.vectors @ vec * 100.0
        share = np.exp(logits - logits.max())
        share /= share.sum()
        garment = np.array([c != "none" for c in labels.categories])
        presence = float(share[garment].sum())  # how much the region looks like any garment
        best = int(np.argmax(np.where(garment, share, -1.0)))
        # Among garments only: a half with a face in it still says which garment it shows.
        certainty = float(share[best]) / max(presence, 1e-9)
        if presence < presence_floor or certainty < share_floor:
            continue
        category = labels.categories[best]
        found.append(Garment(box=box, category=category, confidence=certainty, vector=vec))
        if i == 0 and share[best] >= SINGLE_GARMENT_SHARE:
            # A product photo: the whole image is one garment; its halves are parts of it.
            return found
    # One garment per top-level category: the more certain region wins (a coat seen whole and in
    # the upper half is one coat).
    best_of: dict[str, Garment] = {}
    for g in found:
        root = g.category.split(".")[0]
        if root not in best_of or g.confidence > best_of[root].confidence:
            best_of[root] = g
    result = sorted(best_of.values(), key=lambda g: -g.confidence)[:limit]
    if not result:
        return [Garment(box=boxes[0], category="", confidence=0.0, vector=vectors[0])]
    return result


DEFAULT_MODELS_DIR = Path(__file__).resolve().parents[3] / "models"


class EmbedderMissingError(Exception):
    """EMBEDDING_BACKEND=siglip without the model file."""


def siglip_path(models_dir: Path) -> Path:
    return models_dir / "siglip_base_224" / "vision_model_quantized.onnx"


def embedder_from(models_dir: Path, backend: str, fake_provider: bool) -> ImageEmbedder | None:
    """The embedder of EMBEDDING_BACKEND; None = visual search off (ADR 0021, consequences)."""
    if backend == "off":
        return None
    if backend == "fake":
        return FakeEmbedder()
    path = siglip_path(models_dir)
    if path.exists():
        return SiglipEmbedder(path)
    if backend == "siglip":
        raise EmbedderMissingError(f"{path} is missing: run scripts/fetch_models.py")
    return FakeEmbedder() if fake_provider else None
