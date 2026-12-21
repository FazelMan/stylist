"""Full-length fictional shop models from a face picture or from words (owner, 2026-12-20).

The owner gives the face of a fictional (AI-made) model; this script asks the image model for the
same person full length, in plain catalogue clothes, so the studio can later dress them. Since
2026-12-20 (owner: «خشک و مسخره») the pose, expression and styling come from
ai_worker.ai.request.model_look: relaxed catalogue poses and a warm expression, not an ID photo.
One request at a time through the Model Router (CLAUDE.md rule 1) on a fixed paid route, never
in parallel.

Money (owner's rules): before every request the worst case is written to the budget ledger
(`--budget`, TSV: time, id, model, cents, note) and the run stops before the cap. A request whose
outcome is unclear (timeout, 5xx) stays counted as spent. Each answer is scored against the face
with the local face model (ai_worker.qc.backends.FaceBackend); a model stops after the first
candidate at or above `--target`. Every candidate is kept for the owner to pick.

Inputs and outputs stay outside git (fictional faces still belong to the brand):
    uv run python scripts/generate_personas_from_faces.py MANIFEST.json --out DIR --budget FILE \
        --cap-cents 100 [--only ID ...]
MANIFEST: [{"id", "face", "description": {gender, ageBand, heightCm, bodyShape, skinTone, hair},
            "headwear": str|null, "notes": str|null, "pose": code|str|null, "expression": str|null}]
A pose code of the pose library (STUDIO_POSES) takes its words, so the answers double as the
library's sample photos. --accept-substitutes keeps the first answer of a model made from words
even when the provider substituted the image model (the look is prompt-only, no face to keep).
FAKE_PROVIDER=1 (default) writes fake images; FAKE_PROVIDER=0 calls APInex. With APINEX_SOCKET set
the key comes from the console's account pool (ADR 0075), else from APINEX_API_KEY.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

from PIL import Image

from ai_worker.ai.request import (
    HEADWEAR_WORDS,
    POSE_WORDS,
    PersonaDescription,
    describe_person,
    model_look,
)
from ai_worker.prompts import Prompts
from ai_worker.qc.backends import FaceBackend, NoReferenceFaceError
from ai_worker.router import GenerationRequest, build_router, load_router_config
from ai_worker.router.types import RefImage, Route

CAPABILITY = "identity_pack_create"  # prompt: the same fictional person as Image 1, new pose
ROUTE = Route(provider="apinex", protocol="openai_images", model="nano-banana-3", timeout_s=180)
CENTS_PER_REQUEST = 3  # nano-banana-3 list price (private_beta.PRICES)
FRAME = "Full-length photograph from head to shoes, the whole body inside the frame"
MODELS_DIR = Path(__file__).resolve().parents[1] / "models"


def ledger_spent(path: Path) -> int:
    if not path.exists():
        return 0
    total = 0
    for line in path.read_text(encoding="utf-8").splitlines():
        parts = line.split("\t")
        if len(parts) >= 4 and parts[3].lstrip("-").isdigit():
            total += int(parts[3])
    return total


def ledger_write(path: Path, rid: str, model: str, cents: int, note: str) -> None:
    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    with path.open("a", encoding="utf-8") as f:
        f.write(f"{now}\t{rid}\t{model}\t{cents}\t{note}\n")


def face_jpeg(path: Path) -> bytes:
    with Image.open(path) as img:
        rgb = img.convert("RGB")
        rgb.thumbnail((1024, 1024))
        buf = io.BytesIO()
        rgb.save(buf, "JPEG", quality=92)
        return buf.getvalue()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("manifest", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--budget", type=Path, required=True)
    ap.add_argument("--cap-cents", type=int, required=True)
    ap.add_argument("--tries", type=int, default=4)
    ap.add_argument("--target", type=float, default=0.65)
    ap.add_argument("--only", nargs="*", default=None)
    ap.add_argument("--accept-substitutes", action="store_true")
    args = ap.parse_args()

    fake = os.environ.get("FAKE_PROVIDER", "1") != "0"
    router = build_router(
        load_router_config(),
        fake=fake,
        api_keys={"APINEX_API_KEY": os.environ.get("APINEX_API_KEY", "")},
    )
    faces = FaceBackend(
        MODELS_DIR / "face_yunet" / "face_detection_yunet_2023mar.onnx",
        MODELS_DIR / "face_sface" / "face_recognition_sface_2021dec.onnx",
    )
    prompts = Prompts()
    args.out.mkdir(parents=True, exist_ok=True)
    results = args.out / "results.jsonl"

    for entry in json.loads(args.manifest.read_text(encoding="utf-8")):
        pid = entry["id"]
        if args.only and pid not in args.only:
            continue
        d = PersonaDescription.model_validate(entry["description"])
        look = model_look(d.gender, pid)
        pose_code = entry.get("pose")
        pose = POSE_WORDS.get(pose_code, pose_code) if pose_code else look.pose
        expression = entry.get("expression") or look.expression
        # A headwear code (BANDANA…) takes the studio's own words; free text stays as written.
        headwear = entry.get("headwear")
        headwear = HEADWEAR_WORDS.get(headwear, headwear) if headwear else None
        notes = "; ".join(
            n
            for n in (
                f"{describe_person(d)}, {d.height_cm} cm tall",
                headwear,
                entry.get("notes"),
            )
            if n
        )
        face = entry.get("face")
        reference: Image.Image | None = None
        if face:
            text, version = prompts.render(
                CAPABILITY,
                ROUTE.model,
                {
                    "roles": ["face reference of the model"],
                    "pose": f"{FRAME}, {pose}",
                    "expression": expression,
                    "styling": look.styling,
                    "notes": notes,
                },
            )
            face_path = Path(face).expanduser()
            reference = Image.open(face_path).convert("RGB")
            refs = (RefImage(face_jpeg(face_path), "image/jpeg", "PERSONA"),)
        else:
            # A new fictional model from words only: the studio's own «ساخت مدل» prompt.
            text, version = prompts.render(
                "model_create",
                ROUTE.model,
                {
                    "person": describe_person(d),
                    "model_height_cm": d.height_cm,
                    "notes": entry.get("notes"),
                    "headwear": headwear,
                    "details": None,
                    "pose": pose,
                    "expression": expression,
                    "styling": look.styling,
                    "face": look.face,
                },
            )
            refs = ()
        req = GenerationRequest(prompt=text, images=refs, aspect_ratio="2:3")
        for n in range(1, args.tries + 1):
            spent = ledger_spent(args.budget)
            if spent + CENTS_PER_REQUEST > args.cap_cents:
                print(f"{pid}: cap reached ({spent} of {args.cap_cents} cents), stopping")
                return 2
            rid = f"{pid}-{n}"
            if not fake:
                ledger_write(args.budget, rid, ROUTE.model, CENTS_PER_REQUEST, "reserve worst case")
            attempt = router.run_route(ROUTE, req)
            row: dict[str, object] = {
                "id": rid,
                "prompt_version": version,
                "account": attempt.account_id,
                "ms": attempt.run_ms,
            }
            images = attempt.result.images if attempt.ok and attempt.result else ()
            if not images:
                row["error"] = f"{attempt.error}: {attempt.error_detail}"[:200]
                # 402/401/429 are refused before any generation: not billed.
                definite = "402" in attempt.error_detail or "401" in attempt.error_detail
                if not fake and definite:
                    refund = -CENTS_PER_REQUEST
                    ledger_write(args.budget, rid, ROUTE.model, refund, "refused, not billed")
            else:
                provider_model = attempt.result.provider_model if attempt.result else None
                out = args.out / f"{rid}.png"
                out.write_bytes(images[0])
                with Image.open(io.BytesIO(images[0])) as img:
                    rgb = img.convert("RGB")
                    similarity_score: float | None = None
                    if reference is not None:
                        try:
                            similarity_score = round(faces.similarity(reference, rgb), 3)
                        except NoReferenceFaceError:
                            similarity_score = None
                    row |= {
                        "file": out.name,
                        "size": list(rgb.size),
                        "provider_model": provider_model,
                        "face_similarity": similarity_score,
                    }
            with results.open("a", encoding="utf-8") as f:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
            print(json.dumps(row, ensure_ascii=False))
            similarity = row.get("face_similarity")
            if isinstance(similarity, float) and similarity >= args.target:
                break
            # Without a face to compare, the first answer the requested model really made is
            # kept (an OpenAI-signed answer is a substitute that ignores the prompt, ADR 0073).
            made = str(row.get("provider_model") or "")
            if reference is None and "file" in row:
                if args.accept_substitutes or "c2pa:openai" not in made:
                    break
    print("spent (ledger, worst case):", ledger_spent(args.budget), "cents")
    return 0


if __name__ == "__main__":
    sys.exit(main())
