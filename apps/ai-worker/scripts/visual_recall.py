"""Recall@K of visual search on a test set (M2.2 acceptance, ADR 0021), with the real model.

    uv run python scripts/visual_recall.py DATASET_DIR [--json OUT.json]

DATASET_DIR holds, per garment of scripts/visual_eval_garments.py: `<id>_product.png` (the
catalog photo), `<id>_worn.png` (a person wearing it: the buyer's query) and, for some,
`<id>_alt.png` (another photo of the same item, to calibrate «همین را ارزان‌تر»).

Both sides go through the production path: product photos through media processing (the 400 px
WebP the worker embeds), queries through `find_garments` on the whole photo. Measured:
- Recall@K, pure k-NN (no filter);
- Recall@K with the production default: the garment the shopper would pick (the one whose
  estimated category has the true top-level category, else the most certain) and its estimated
  top-level category as filter; and with no choice at all (first garment);
- Lucene scores ((1 + cosine) / 2) of same-item pairs (product vs alt) and of the nearest
  different item, for the «ارزان‌تر» floor.
No network: the model files come from LOCAL_MODELS_DIR (scripts/fetch_models.py).
"""

import argparse
import io
import json
import os
import statistics
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from visual_eval_garments import GARMENTS

from ai_worker.media.processing import process_image
from ai_worker.router.embedding import (
    DEFAULT_MODELS_DIR,
    SiglipEmbedder,
    find_garments,
    load_labels,
    siglip_path,
)

KS = (1, 5, 10, 20)


def root(category: str | None) -> str | None:
    return category.split(".")[0] if category else None


def lucene(cos: float) -> float:
    return (1 + cos) / 2


def recall(ranks: list[int | None], k: int) -> float:
    return sum(1 for r in ranks if r is not None and r < k) / len(ranks)


def rank_of(target: int, query: np.ndarray, corpus: np.ndarray, allowed: np.ndarray) -> int | None:
    scores = corpus @ query
    scores = np.where(allowed, scores, -np.inf)
    order = np.argsort(-scores)
    if not allowed[target]:
        return None
    return int(np.where(order == target)[0][0])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("dataset", type=Path)
    ap.add_argument("--json", type=Path)
    ap.add_argument("--sweep", action="store_true", help="tune thresholds on the odd garments")
    ap.add_argument("--presence", type=float, default=None)
    ap.add_argument("--share", type=float, default=None)
    args = ap.parse_args()
    models = Path(os.environ.get("LOCAL_MODELS_DIR") or DEFAULT_MODELS_DIR)
    embedder = SiglipEmbedder(siglip_path(models))
    labels = load_labels()

    items = [g for g in GARMENTS if (args.dataset / f"{g[0]}_product.png").exists()]
    ids = [g[0] for g in items]
    roots = np.array([root(g[1]) for g in items])

    products = []
    for gid in ids:
        processed = process_image((args.dataset / f"{gid}_product.png").read_bytes())
        products.append(Image.open(io.BytesIO(processed.derivatives[400].data)))
    corpus = embedder.embed(products)

    worn_imgs = {
        i: Image.open(args.dataset / f"{gid}_worn.png").convert("RGB")
        for i, gid in enumerate(ids)
        if (args.dataset / f"{gid}_worn.png").exists()
    }
    everything = np.ones(len(ids), dtype=bool)

    def evaluate(subset: list[int], presence: float | None, share: float | None) -> dict:
        plain: list[int | None] = []
        chosen: list[int | None] = []
        first: list[int | None] = []
        category_hit = 0
        detected = 0
        seconds: list[float] = []
        for i in subset:
            start = time.perf_counter()
            garments = find_garments(
                worn_imgs[i], embedder, labels, min_presence=presence, min_label_share=share
            )
            seconds.append(time.perf_counter() - start)
            detected += len(garments)
            plain.append(rank_of(i, garments[0].vector, corpus, everything))
            pick = next((g for g in garments if root(g.category) == roots[i]), None)
            if pick is not None:
                category_hit += 1
            pick = pick or garments[0]
            f = root(pick.category)
            chosen.append(rank_of(i, pick.vector, corpus, roots == f if f else everything))
            g0 = garments[0]
            f0 = root(g0.category)
            first.append(rank_of(i, g0.vector, corpus, roots == f0 if f0 else everything))
        n = max(len(subset), 1)
        return {
            "queries": len(subset),
            "recall_plain": {k: recall(plain, k) for k in KS},
            "recall_chosen_garment_with_category": {k: recall(chosen, k) for k in KS},
            "recall_first_garment_with_category": {k: recall(first, k) for k in KS},
            "true_category_among_garments": category_hit / n,
            "garments_per_query": detected / n,
            "query_seconds_median": statistics.median(seconds) if seconds else None,
        }

    with_query = sorted(worn_imgs)
    # Thresholds are tuned on the odd garments only; the even ones are the held-out half.
    dev = [i for i in with_query if int(ids[i][1:]) % 2 == 1]
    held = [i for i in with_query if int(ids[i][1:]) % 2 == 0]
    presence, share = args.presence, args.share
    sweep = []
    if args.sweep:
        for p_ in (0.02, 0.05, 0.1, 0.2, 0.3):
            for s_ in (0.2, 0.3, 0.35, 0.45):
                r = evaluate(dev, p_, s_)
                c = r["recall_chosen_garment_with_category"]
                sweep.append({"presence": p_, "share": s_, "r20": c[20], "r5": c[5]})
        best = max(sweep, key=lambda x: (x["r20"], x["r5"]))
        presence, share = best["presence"], best["share"]

    # «ارزان‌تر»: same item (product vs alt) and nearest different item of the same top level.
    same: list[float] = []
    for i, gid in enumerate(ids):
        alt = args.dataset / f"{gid}_alt.png"
        if alt.exists():
            processed = process_image(alt.read_bytes())
            v = embedder.embed([Image.open(io.BytesIO(processed.derivatives[400].data))])[0]
            same.append(lucene(float(corpus[i] @ v)))
    nearest_other: list[float] = []
    for i in range(len(ids)):
        sims = corpus @ corpus[i]
        mask = (roots == roots[i]) & (np.arange(len(ids)) != i)
        if mask.any():
            nearest_other.append(lucene(float(sims[mask].max())))

    def pct(xs: list[float], q: float) -> float:
        return float(np.percentile(xs, q)) if xs else float("nan")

    report = {
        "model": embedder.model_id,
        "corpus": len(ids),
        "images": len(ids) + len(with_query) + len(same),
        "thresholds": {"min_presence": presence, "min_label_share": share},
        "all": evaluate(with_query, presence, share),
        "dev_odd": evaluate(dev, presence, share),
        "held_out_even": evaluate(held, presence, share),
        "sweep_on_dev": sweep,
        "cheaper": {
            "same_item_pairs": len(same),
            "same_item_score_min": min(same) if same else None,
            "same_item_score_p10": pct(same, 10),
            "same_item_score_median": pct(same, 50),
            "nearest_other_score_median": pct(nearest_other, 50),
            "nearest_other_score_p90": pct(nearest_other, 90),
            "nearest_other_score_max": max(nearest_other) if nearest_other else None,
        },
    }
    print(json.dumps(report, indent=2))
    if args.json:
        args.json.write_text(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
