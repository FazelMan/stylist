"""Builds src/ai_worker/router/siglip_labels.npz: SigLIP text vectors of the garment prompts with
the taxonomy category each stands for ("none" = not a garment). Run after fetching the optional
text model and tokenizer (`scripts/fetch_models.py --with-optional`); commit the result.

    uv run python scripts/build_labels.py
"""

import os
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from ai_worker.router.embedding import LABELS_FILE, SIGLIP_MODEL_ID  # noqa: E402

# (category id of packages/db seed, English prompt: SigLIP base reads English best)
PROMPTS: list[tuple[str, str]] = [
    ("top.tshirt", "a photo of a t-shirt"),
    ("top.tshirt", "a photo of a long-sleeve top"),
    ("top.tshirt", "a photo of a tank top"),
    ("top.shirt", "a photo of a button-up shirt"),
    ("top.blouse", "a photo of a women's blouse"),
    ("top.sweatshirt", "a photo of a hoodie or sweatshirt"),
    ("top.knit", "a photo of a knitted sweater"),
    ("top.crop", "a photo of a crop top"),
    ("outer.jacket", "a photo of a jacket"),
    ("outer.manteau", "a photo of a long women's manteau coat"),
    ("outer.coat", "a photo of a long overcoat"),
    ("bottom.trousers", "a photo of trousers"),
    ("bottom.jeans", "a photo of jeans"),
    ("bottom.skirt", "a photo of a skirt"),
    ("bottom.shorts", "a photo of shorts"),
    ("one.dress", "a photo of a dress"),
    ("one.jumpsuit", "a photo of a jumpsuit"),
    ("set.full", "a photo of a matching two-piece outfit set"),
    ("none", "a photo of a face"),
    ("none", "a photo of a person standing"),
    ("none", "a photo of a room"),
    ("none", "a photo of a street"),
    ("none", "a photo of shoes"),
    ("none", "a photo of a handbag"),
    ("none", "a screenshot of text"),
]


def main() -> int:
    d = Path(os.environ.get("LOCAL_MODELS_DIR") or ROOT / "models") / "siglip_base_224"
    tok = Tokenizer.from_file(str(d / "tokenizer.json"))
    # SigLIP was trained with padding="max_length" (64) and the pad token </s> (id 1).
    tok.enable_padding(length=64, pad_id=1, pad_token="</s>")  # noqa: S106 (a token, not a password)
    tok.enable_truncation(max_length=64)
    ids = np.array([e.ids for e in tok.encode_batch([p for _, p in PROMPTS])], dtype=np.int64)
    session = ort.InferenceSession(str(d / "text_model_quantized.onnx"))
    vectors = session.run(["pooler_output"], {"input_ids": ids})[0].astype(np.float32)
    vectors /= np.linalg.norm(vectors, axis=1, keepdims=True)
    np.savez(
        LABELS_FILE,
        names=np.array([p for _, p in PROMPTS]),
        categories=np.array([c for c, _ in PROMPTS]),
        vectors=vectors,
        model_id=np.array(SIGLIP_MODEL_ID),
    )
    print(f"wrote {LABELS_FILE.name}: {len(PROMPTS)} prompts")
    return 0


if __name__ == "__main__":
    sys.exit(main())
