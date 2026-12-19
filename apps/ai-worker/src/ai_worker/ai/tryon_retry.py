"""One job or layer only. Correct a failed check without reusing the failed image."""

from collections.abc import Callable
from dataclasses import replace

from ai_worker.qc import Evaluation
from ai_worker.router import GenerationRequest, GenerationResult, Route

HINTS = {
    "face_preservation": "Retain the original subject of Image 1. "
    "Do not generate a new model. "
    "Keep the exact eyes, nose, jaw, age, expression and hair.",
    "face_appearance": "Do not retouch the face, lighting or complexion.",
    "outfit_context": "Keep every other garment and the original shoes, "
    "floor and camera position identical.",
    "garment_change": "Replace the selected garment fully with the product from Image 2.",
    "color_delta_e": "Match the product hue and brightness without recolouring the scene.",
    "logo_text": "Copy visible lettering exactly at its original placement and scale.",
    "garment_similarity": "Reproduce the product material, print and construction exactly.",
}


def correction(checks: set[str]) -> str:
    if "safety" in checks:
        return ""
    return " ".join(sentence for check, sentence in HINTS.items() if check in checks)


class TryonRetry:
    def __init__(
        self,
        build: Callable[[Route], GenerationRequest],
        evaluate: Callable[[GenerationResult, Route], Evaluation],
        versions: dict[str, str],
    ):
        self.build = build
        self.judge = evaluate
        self.versions = versions
        self.hint = ""

    def request(self, route: Route) -> GenerationRequest:
        request = self.build(route)
        if self.hint and route.provider == "apinex":
            if route.key in self.versions:
                self.versions[route.key] += "+repair@1"
            return replace(request, prompt=request.prompt + "\n" + self.hint)
        return request

    def evaluate(self, result: GenerationResult, route: Route) -> Evaluation:
        ev = self.judge(result, route)
        self.hint = ""
        if ev.hard_fail and not ev.content_blocked and route.provider == "apinex":
            self.hint = correction({r.check for r in ev.results if r.verdict == "FAIL"})
        return ev
