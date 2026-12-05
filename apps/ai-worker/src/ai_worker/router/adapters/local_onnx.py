"""LocalOnnxAdapter (docs/03 §1.3, §5): in-process models (background removal, pose, parsing).

No local model has a license ADR yet (Decision Q36, T7), so no model is registered and the Router
skips `local` routes. A model is added here only together with its ADR in docs/adr/."""

from collections.abc import Callable

from ai_worker.router.types import (
    AdapterError,
    ErrorKind,
    GenerationRequest,
    GenerationResult,
    Route,
)

LocalModel = Callable[[GenerationRequest], GenerationResult]


class LocalOnnxAdapter:
    name = "local_onnx"

    def __init__(self, models: dict[str, LocalModel] | None = None) -> None:
        # model name (routing.yaml) → callable; empty until a license ADR exists.
        self._models = dict(models or {})

    def available(self, route: Route) -> bool:
        return route.model in self._models

    def run(self, req: GenerationRequest, route: Route) -> GenerationResult:
        model = self._models.get(route.model)
        if model is None:
            raise AdapterError(ErrorKind.PROVIDER_ERROR, "MODEL_NOT_LICENSED")
        return model(req)
