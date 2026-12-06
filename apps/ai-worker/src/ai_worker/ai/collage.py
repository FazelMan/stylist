"""Reference collage for routes whose provider uses only the first input image (route option
`compose_refs`, P0.3 2026-12-07).

APInex accepts several `image` parts on /images/edits but its models see only the first one: with
a person and a garment as two parts, free/nano-banana-2 ignored the garment and invented another
(once a branded t-shirt); grok-imagine-2 did the same (Q153). One image with the references side by
side, left to right in role order, and a sentence that maps "Image k" to panel k, gave the right
garment on the same person. The collage is built from the prepared references (no EXIF) and the
added sentence is part of the prompt the trace records; its version is `collage@1`."""

import io
from collections.abc import Sequence

from PIL import Image

from ai_worker.router import RefImage
from ai_worker.router.types import RefRole

COLLAGE_VERSION = "collage@1"
PANEL_HEIGHT = 1024
GAP = 24


def collage_preamble(panels: int) -> str:
    return (
        f"The input is one picture made of {panels} panels side by side, left to right, "
        "separated by white gaps. In the text below, Image k means panel k from the left. "
        "Return one single photo, not a collage and not the separate panels.\n"
    )


def compose(images: Sequence[RefImage]) -> RefImage:
    """Panels of equal height (at most PANEL_HEIGHT, never upscaled past the smallest input),
    white gaps, one JPEG. The role is the first reference's."""
    if not images:
        raise ValueError("no image to compose")
    opened = [Image.open(io.BytesIO(img.data)).convert("RGB") for img in images]
    height = min(PANEL_HEIGHT, *(im.height for im in opened))
    panels = [
        im.resize((max(1, round(im.width * height / im.height)), height), Image.Resampling.LANCZOS)
        for im in opened
    ]
    width = sum(p.width for p in panels) + GAP * (len(panels) - 1)
    canvas = Image.new("RGB", (width, height), "white")
    x = 0
    boxes: list[tuple[RefRole, int, int]] = []
    for img, panel in zip(images, panels, strict=True):
        canvas.paste(panel, (x, 0))
        boxes.append((img.role, x, x + panel.width))
        x += panel.width + GAP
    out = io.BytesIO()
    canvas.save(out, format="JPEG", quality=92)
    return RefImage(out.getvalue(), "image/jpeg", images[0].role, tuple(boxes))
