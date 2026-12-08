"""Python SDK of the Stylist platform API (/v2), M3.5.

Standard library only (urllib), so integrators add no dependency. The server validates every
request again; the shapes are documented at /v2/openapi.json.

Idempotency: `create_studio_job` and `create_tryon` send an `Idempotency-Key`. Keep the key of a
request and pass it again when you retry it (after a timeout, say): the same key returns the same
job and reserves no new credits. A key generated per call protects only that one call.
"""

from __future__ import annotations

import json
import time
import uuid
from typing import Any, Callable
from urllib import error, parse, request

__all__ = ["ROUTES", "StylistApiError", "StylistClient"]

# Kept equal to `platformApiEndpoints` in @stylist/contracts by a parity test.
ROUTES: dict[str, tuple[str, str]] = {
    "me": ("GET", "/v2/me"),
    "studioCreate": ("POST", "/v2/studio/jobs"),
    "job": ("GET", "/v2/jobs/:jobId"),
    "tryonPhoto": ("POST", "/v2/tryon/photos"),
    "tryonPhotoCheck": ("POST", "/v2/tryon/photos/:photoId/check"),
    "tryonPhotoDelete": ("POST", "/v2/tryon/photos/:photoId/delete"),
    "tryonCreate": ("POST", "/v2/tryon/jobs"),
    "tryonJob": ("POST", "/v2/tryon/jobs/:jobId"),
    "size": ("POST", "/v2/size/advice"),
    "search": ("GET", "/v2/search"),
    "stylist": ("POST", "/v2/stylist"),
    "usage": ("GET", "/v2/usage"),
}

_TERMINAL = {"SUCCEEDED", "FAILED", "NEEDS_REVIEW", "EXPIRED", "CANCELLED"}

Json = dict[str, Any]
# (method, url, headers, body) -> (status, body bytes)
Transport = Callable[[str, str, dict[str, str], "bytes | None"], "tuple[int, bytes]"]


class StylistApiError(Exception):
    """An error answer: `code` is the fixed domain code, e.g. CREDITS_INSUFFICIENT."""

    def __init__(self, code: str, message: str, status: int, request_id: str | None = None):
        super().__init__(message)
        self.code = code
        self.status = status
        self.request_id = request_id


def _urllib_transport(
    method: str, url: str, headers: dict[str, str], body: bytes | None
) -> tuple[int, bytes]:
    req = request.Request(url, data=body, headers=headers, method=method)
    try:
        with request.urlopen(req, timeout=60) as res:  # noqa: S310 (the integrator's base URL)
            return res.status, res.read()
    except error.HTTPError as e:
        return e.code, e.read()


class StylistClient:
    def __init__(
        self,
        api_key: str,
        base_url: str,
        transport: Transport | None = None,
        new_idempotency_key: Callable[[], str] | None = None,
    ) -> None:
        if not api_key.startswith(("sk_live_", "sk_test_")):
            raise ValueError("Invalid Stylist API key")
        self._key = api_key
        self._base = base_url.rstrip("/")
        self._transport = transport or _urllib_transport
        self._new_key = new_idempotency_key or (lambda: str(uuid.uuid4()))

    @property
    def sandbox(self) -> bool:
        """True for a sandbox key: fixed answers, no AI job, no credits."""
        return self._key.startswith("sk_test_")

    def _call(
        self,
        name: str,
        params: dict[str, str] | None = None,
        query: dict[str, str | None] | None = None,
        body: Json | None = None,
        idempotency_key: str | None = None,
    ) -> Json:
        method, path = ROUTES[name]
        for key, value in (params or {}).items():
            path = path.replace(f":{key}", parse.quote(value, safe=""))
        if ":" in path:
            raise ValueError(f"Missing path parameter in {path}")
        q = {k: v for k, v in (query or {}).items() if v is not None}
        url = f"{self._base}{path}" + (f"?{parse.urlencode(q)}" if q else "")
        headers = {"accept": "application/json", "authorization": f"Bearer {self._key}"}
        data = None
        if body is not None:
            headers["content-type"] = "application/json"
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        if idempotency_key:
            headers["idempotency-key"] = idempotency_key
        status, raw = self._transport(method, url, headers, data)
        payload = json.loads(raw.decode("utf-8")) if raw else None
        if status >= 400:
            err = (payload or {}).get("error") or {} if isinstance(payload, dict) else {}
            raise StylistApiError(
                err.get("code", "INTERNAL_ERROR"),
                err.get("message", f"HTTP {status}"),
                status,
                err.get("requestId"),
            )
        return payload if isinstance(payload, dict) else {}

    def me(self) -> Json:
        return self._call("me")

    def create_studio_job(self, body: Json, idempotency_key: str | None = None) -> Json:
        """Credits are reserved now, charged only on delivery and released on failure."""
        return self._call(
            "studioCreate", body=body, idempotency_key=idempotency_key or self._new_key()
        )

    def job(self, job_id: str) -> Json:
        return self._call("job", params={"jobId": job_id})

    def tryon_photo_upload(
        self, end_user_ref: str, content_type: str, size_bytes: int, consent: bool
    ) -> Json:
        """`consent=True`: the end user accepted the try-on consent text (adult, own photo)."""
        body = {
            "endUserRef": end_user_ref,
            "contentType": content_type,
            "bytes": size_bytes,
            "consent": consent,
        }
        return self._call("tryonPhoto", body=body)

    def tryon_photo_check(self, photo_id: str, end_user_ref: str) -> Json:
        return self._call(
            "tryonPhotoCheck", params={"photoId": photo_id}, body={"endUserRef": end_user_ref}
        )

    def tryon_photo_delete(self, photo_id: str, end_user_ref: str) -> Json:
        """The end user's «delete my photo»: the photo and its results go at once."""
        return self._call(
            "tryonPhotoDelete", params={"photoId": photo_id}, body={"endUserRef": end_user_ref}
        )

    def create_tryon(self, body: Json, idempotency_key: str | None = None) -> Json:
        return self._call(
            "tryonCreate", body=body, idempotency_key=idempotency_key or self._new_key()
        )

    def tryon(self, job_id: str, end_user_ref: str) -> Json:
        return self._call("tryonJob", params={"jobId": job_id}, body={"endUserRef": end_user_ref})

    def wait_for_tryon(
        self, job_id: str, end_user_ref: str, interval: float = 2.0, timeout: float = 120.0
    ) -> Json:
        until = time.monotonic() + timeout
        while True:
            view = self.tryon(job_id, end_user_ref)
            if view.get("status") in _TERMINAL or time.monotonic() >= until:
                return view
            time.sleep(interval)

    def size_advice(self, product_id: str, profile: Json) -> Json:
        """The measurements are used for this answer only; the server stores nothing."""
        return self._call("size", body={"productId": product_id, "profile": profile})

    def search(self, **filters: str | None) -> Json:
        return self._call("search", query=dict(filters))

    def stylist(self, body: Json) -> Json:
        return self._call("stylist", body=body)

    def usage(self, date_from: str, date_to: str) -> Json:
        """Calls per product and the rial estimate (digit strings) for YYYY-MM-DD dates."""
        return self._call("usage", query={"from": date_from, "to": date_to})
