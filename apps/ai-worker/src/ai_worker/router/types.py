"""Value types shared by the Router and its adapters (docs/03 §1.3). No I/O here."""

from dataclasses import dataclass, field
from decimal import Decimal
from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class ErrorKind(StrEnum):
    """Why an attempt failed. Fallback happens only for kinds listed in fallback_policy.on."""

    TIMEOUT = "TIMEOUT"
    PROVIDER_5XX = "PROVIDER_5XX"
    RATE_LIMITED = "RATE_LIMITED"
    CONTENT_REFUSED = "CONTENT_REFUSED"
    MALFORMED_OUTPUT = "MALFORMED_OUTPUT"
    PROVIDER_ERROR = "PROVIDER_ERROR"
    QC_HARD_FAIL = "QC_HARD_FAIL"
    # ADR 0084: another vendor's model answered (its C2PA signature is in Route.reject_signers).
    MODEL_SUBSTITUTED = "MODEL_SUBSTITUTED"


class AdapterError(Exception):
    """A failed provider call, classified (docs/03 §1.3: a refusal is not a provider error)."""

    def __init__(self, kind: ErrorKind, detail: str = "", retry_after: float | None = None):
        super().__init__(f"{kind}: {detail}" if detail else str(kind))
        self.kind = kind
        self.detail = detail
        self.retry_after = retry_after


# APInex free chat routes share a daily limit. The prefix does not indicate image pricing.
FREE_MODEL_PREFIX = "free/"
# The 429 body of APInex when that limit is reached (seen 1405/09/24), and the error detail the
# Router reads to skip every free route of the provider until the limit resets.
FREE_QUOTA_MARK = "Daily free-model request limit reached"
FREE_QUOTA_EXHAUSTED = "FREE_QUOTA_EXHAUSTED"


class Route(BaseModel):
    """One entry of routing.yaml: provider + protocol + model, with per-route options."""

    model_config = ConfigDict(extra="forbid", frozen=True)
    provider: str
    protocol: str | None = None
    model: str
    timeout_s: float = Field(default=120, gt=0, le=600)
    candidates: int = Field(default=1, ge=1, le=8)
    use_markup_mask: bool = False
    # JSON output mode of openai_chat: json_schema (strict, the default) or json_object (the schema
    # goes in the system message; some models write broken Persian under strict decoding, M1.8).
    response_format: Literal["json_schema", "json_object"] | None = None
    # The provider's model sees only the first input image (APInex, P0.3): the request builder
    # sends one side-by-side collage of the references instead (ai/collage.py). A markup mask
    # belongs to one reference, so the two options exclude each other.
    compose_refs: bool = False
    # ADR 0084: C2PA signers that prove another model answered (APInex serves nano-banana-3 from an
    # OpenAI model at times, which ignores the references). Such an answer is never used.
    reject_signers: tuple[str, ...] = ()
    # ADR 0084: the one input image goes inside a JSON body (a data URI, APInex image docs) instead
    # of a multipart file part: gpt-image-2.6-flare kept the photo in 2 of 2 restyles that way, and
    # in 0 of 2 of the same cases as multipart. Needs compose_refs, which makes it one image.
    json_image: bool = False

    @model_validator(mode="after")
    def _mask_or_collage(self) -> "Route":
        if self.compose_refs and self.use_markup_mask:
            raise ValueError("compose_refs and use_markup_mask exclude each other")
        if self.json_image and not self.compose_refs:
            raise ValueError("json_image needs compose_refs")
        return self

    @property
    def key(self) -> str:
        return f"{self.provider}:{self.model}"


RefRole = Literal["PERSON", "PERSONA", "GARMENT", "DETAIL"]


@dataclass(frozen=True)
class RefImage:
    data: bytes
    mime: str
    role: RefRole
    # A collage (route option compose_refs): (role, x0, x1) of each panel, left to right. Local
    # bookkeeping only (the FakeAdapter crops the garment panel); never sent to a provider.
    panels: tuple[tuple[RefRole, int, int], ...] = ()


@dataclass(frozen=True)
class GenerationRequest:
    """What an adapter sends. Images keep the fixed role order of docs/03 §3.1."""

    prompt: str
    images: tuple[RefImage, ...] = ()
    system: str | None = None
    output: Literal["image", "text", "json"] = "image"
    json_schema: dict[str, Any] | None = None
    mask: bytes | None = None
    aspect_ratio: str = "2:3"
    # sha256 of the job id: the only identifier sent to an aggregator (docs/03 §1.4).
    user_ref: str | None = None
    # Constant part of the prompt that providers may cache (AnthropicMessagesAdapter).
    cacheable_prefix: str | None = None
    # Sent as `seed` where the protocol has one; set only by tools/benchmark (Decision Q109).
    seed: int | None = None


@dataclass(frozen=True)
class GenerationResult:
    images: tuple[bytes, ...] = ()
    text: str | None = None
    json: Any = None
    provider_ms: int | None = None
    # Real cost as reported by the provider; never estimated (docs/03 §1.3).
    cost: Decimal | None = None
    cost_unit: str | None = None
    provider_model: str | None = None
    # Vendors named in the C2PA manifests of the images (openai_images adapter).
    signers: tuple[str, ...] = ()
    meta: dict[str, Any] = field(default_factory=dict)
