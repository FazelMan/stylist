"""Model lists of the providers in providers.yaml. Responses are validated with Pydantic; unknown
fields are kept in `params` / `pricing` as the provider sent them."""

from dataclasses import dataclass, field
from typing import Any

import httpx
from ai_worker.router import ProviderConfig
from pydantic import BaseModel, ConfigDict, ValidationError

TIMEOUT_S = 30.0


class SyncError(Exception):
    """A provider's list could not be read; its catalog rows are left as they are."""


@dataclass(frozen=True)
class CatalogEntry:
    provider: str
    model_id: str
    output_modality: str  # TEXT | IMAGE
    supports_image_in: bool
    supports_mask: bool = False
    max_ref_images: int | None = None
    params: dict[str, Any] = field(default_factory=dict)
    pricing: dict[str, Any] = field(default_factory=dict)
    deprecated: bool = False


class _Architecture(BaseModel):
    model_config = ConfigDict(extra="allow")
    input_modalities: list[str] = []
    output_modalities: list[str] = []


class _Model(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: str
    architecture: _Architecture | None = None
    pricing: dict[str, Any] = {}
    supported_parameters: list[str] = []
    expiration_date: str | None = None
    deprecated: bool = False


class _List(BaseModel):
    data: list[_Model]


def _get(client: httpx.Client, url: str, headers: dict[str, str], **params: str) -> list[_Model]:
    try:
        resp = client.get(url, headers=headers, params=params or None, timeout=TIMEOUT_S)
    except httpx.HTTPError as err:
        raise SyncError(f"{url}: {type(err).__name__}") from err
    if resp.status_code != 200:
        raise SyncError(f"{url}: HTTP {resp.status_code}")
    try:
        return _List.model_validate_json(resp.content).data
    except ValidationError as err:
        raise SyncError(f"{url}: malformed list") from err


def _entry(provider: str, m: _Model, modality: str) -> CatalogEntry:
    arch = m.architecture or _Architecture()
    extra = {k: v for k, v in (m.model_extra or {}).items() if k not in ("name", "description")}
    # Image endpoints describe their inputs in their own fields (e.g. max_input_images).
    max_refs = extra.get("max_input_images") or extra.get("max_reference_images")
    params: dict[str, Any] = {"supported_parameters": m.supported_parameters, **extra}
    return CatalogEntry(
        provider=provider,
        model_id=m.id,
        output_modality=modality,
        supports_image_in="image" in arch.input_modalities or bool(max_refs),
        supports_mask="mask" in m.supported_parameters or bool(extra.get("supports_mask")),
        max_ref_images=int(max_refs) if isinstance(max_refs, int | float) else None,
        params=params,
        pricing=m.pricing,
        deprecated=m.deprecated or m.expiration_date is not None,
    )


def fetch_provider(
    client: httpx.Client, name: str, provider: ProviderConfig, api_key: str
) -> list[CatalogEntry]:
    """OpenRouter: /images/models and /models?output_modalities=image (images), /models (text).
    APInex: /models. A model listed as an image model is stored once, as IMAGE."""
    base = provider.base_url.rstrip("/")
    headers = {"Authorization": f"Bearer {api_key}", **provider.extra_headers}
    entries: dict[str, CatalogEntry] = {}
    if name == "openrouter":
        for m in _get(client, f"{base}/images/models", headers):
            entries[m.id] = _entry(name, m, "IMAGE")
        for m in _get(client, f"{base}/models", headers, output_modalities="image"):
            entries.setdefault(m.id, _entry(name, m, "IMAGE"))
    for m in _get(client, f"{base}/models", headers):
        arch = m.architecture or _Architecture()
        modality = "IMAGE" if "image" in arch.output_modalities else "TEXT"
        entries.setdefault(m.id, _entry(name, m, modality))
    return list(entries.values())
