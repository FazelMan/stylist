from unittest.mock import Mock

import numpy as np
from ai_worker.qc import Decision, Evaluation
from ai_worker.qc.backends import Face
from ai_worker.qc.checks import QcResult
from ai_worker.router import Route
from ai_worker.router.types import FREE_QUOTA_EXHAUSTED
from PIL import Image

from benchmark.tryon_details import compare


def test_detail_review_never_releases_an_image_or_retries_a_refusal() -> None:
    route = Route(provider="apinex", protocol="openai_chat", model="free/gemini-3.8-flash")
    router = Mock()
    router.routes.return_value = [route]
    im = Image.new("RGB", (300, 500))
    locate = Mock(return_value=Face((100, 5, 50, 62), np.zeros((5, 2)), 1))
    ev = Evaluation(Decision("PASS", "SUCCEEDED", False), [], 0)
    args = (router, locate, "top.shirt", im, im, ev)
    assert compare(*args) is None
    router.run_route.assert_not_called()
    ev.results.extend(QcResult(x, "hard", "PASS") for x in ["safety", "face_preservation"])
    router.run_route.return_value = Mock(ok=False, error_detail="refusal")
    assert compare(*args, allow_paid=True) is None
    assert router.run_route.call_count == 1
    router.run_route.side_effect = [
        Mock(ok=False, error_detail=FREE_QUOTA_EXHAUSTED),
        Mock(
            ok=True,
            result=Mock(
                json=dict(
                    cut="MATCH",
                    pattern="ABSENT",
                    logo="MISMATCH",
                    stitching="UNCLEAR",
                    color="MATCH",
                )
            ),
        ),
    ]
    result = compare(*args, allow_paid=True)
    assert result and result.flags == ["stitching", "logo"]
    assert router.run_route.call_args.args[0].model == "gemini-3.8-flash"
    assert router.run_route.call_args.kwargs["personal_images"]
