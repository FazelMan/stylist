"""Photos of the 12 public library personas (Q211, owner request 2026-12-08).

One full-length studio photo per persona from its coded description (the same `model_create`
prompt as «ساخت مدل اختصاصی»), through the Model Router (CLAUDE.md rule 1) and ONLY on the free
APInex route: a paid route is never called here. Output:
apps/api/src/modules/studio/library-personas/{id}.webp, bundled with the API (no external runtime
dependency, rule 9): shown in the library and sent as the PERSONA reference of studio jobs.

Run from apps/ai-worker (the key comes from the environment, never from this file):
    uv run --env-file ../../.env python scripts/generate_library_personas.py [--only ID ...]
FAKE_PROVIDER=1 (default here) writes fake images; FAKE_PROVIDER=0 calls APInex.
"""

from __future__ import annotations

import argparse
import io
import os
import sys
from pathlib import Path

import httpx
from PIL import Image

from ai_worker.ai.request import PersonaDescription, describe_person
from ai_worker.prompts import Prompts
from ai_worker.router import GenerationRequest, build_router, load_router_config

CAPABILITY = "model_create"
FREE_MODEL = "free/nano-banana-2"
OUT_DIR = (
    Path(__file__).resolve().parents[2] / "api" / "src" / "modules" / "studio" / "library-personas"
)
TRIES = 8  # ~30-40% of APInex image requests fail with a 502

# Same formula as PERSONA_SEED in packages/db/src/seed-data.ts.
SHAPES = ("SLIM", "AVERAGE", "PLUS")
AGES = ("18_25", "26_35", "36_45")
SKINS = ("MEDIUM", "LIGHT", "OLIVE")


def personas() -> list[tuple[str, PersonaDescription]]:
    out: list[tuple[str, PersonaDescription]] = []
    for gender, letter, heights in (
        ("FEMALE", "f", (158, 163, 167, 170, 174, 178)),
        ("MALE", "m", (168, 173, 177, 181, 185, 190)),
    ):
        for i, h in enumerate(heights):
            d = PersonaDescription.model_validate(
                {
                    "gender": gender,
                    "ageBand": AGES[(i // 2) % 3],
                    "heightCm": h,
                    "bodyShape": SHAPES[i % 3],
                    "skinTone": SKINS[(i + 1) % 3],
                    "hair": "COVERED" if gender == "FEMALE" else "SHORT",
                }
            )
            out.append((f"public-persona-{letter}{i + 1}", d))
    return out


def details(d: PersonaDescription) -> str:
    # Library images are published in Iran: modest, neutral clothes (Q211).
    if d.gender == "FEMALE":
        return (
            "Iranian fashion catalog photo. Hair fully covered by a simple plain headscarf, "
            "plain neutral long-sleeve top and wide trousers, simple shoes"
        )
    return "Iranian fashion catalog photo. Plain neutral long-sleeve shirt, chinos, simple shoes"


def balance(key: str) -> str:
    if not key:
        return "-"
    try:
        r = httpx.get(
            "https://api.apinex.bond/v1/balance",
            headers={"Authorization": f"Bearer {key}"},
            timeout=20,
        )
        return str(r.json().get("balance_usd", "?"))
    except httpx.HTTPError as err:
        return f"unavailable ({type(err).__name__})"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", default=None)
    ap.add_argument("--force", action="store_true", help="redo existing files")
    args = ap.parse_args()

    fake = os.environ.get("FAKE_PROVIDER", "1") != "0"
    key = os.environ.get("APINEX_API_KEY", "")
    config = load_router_config()
    router = build_router(config, fake=fake, api_keys={"APINEX_API_KEY": key})
    route = next(r for r in router.routes(CAPABILITY) if r.model == FREE_MODEL)
    prompts = Prompts()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if not fake:
        print("balance before:", balance(key))

    failed: list[str] = []
    for pid, d in personas():
        if args.only and pid not in args.only:
            continue
        out = OUT_DIR / f"{pid}.webp"
        if out.exists() and not args.force:
            print(pid, "exists")
            continue
        text, version = prompts.render(
            CAPABILITY,
            route.model,
            {
                "person": describe_person(d),
                "model_height_cm": d.height_cm,
                "notes": None,
                "details": details(d),
            },
        )
        req = GenerationRequest(prompt=text, images=(), aspect_ratio="2:3")
        for attempt in range(1, TRIES + 1):
            result = router.run_route(route, req)
            if result.ok and result.result and result.result.images:
                with Image.open(io.BytesIO(result.result.images[0])) as img:
                    img = img.convert("RGB")
                    # The free model may ignore 2:3 and return a square: crop the centre.
                    w, h = img.size
                    if w * 3 > h * 2:
                        cw = h * 2 // 3
                        img = img.crop(((w - cw) // 2, 0, (w - cw) // 2 + cw, h))
                    img.thumbnail((768, 1152))
                    img.save(out, "WEBP", quality=82, method=6)
                print(pid, "ok", version, f"attempt {attempt}", out.stat().st_size, "bytes")
                break
            print(pid, "retry", attempt, result.error)
        else:
            failed.append(pid)
    if not fake:
        print("balance after:", balance(key))
    if failed:
        print("failed:", " ".join(failed))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
