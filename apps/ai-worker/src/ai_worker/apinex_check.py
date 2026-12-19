"""Read-only APINEX connectivity probe. Run inside the worker to use its egress path."""

import json
import os
import sys
from decimal import Decimal, InvalidOperation

import httpx

from ai_worker.router import load_router_config


def check(client: httpx.Client, key: str) -> str:
    if not key:
        return "missing_key"
    try:
        # Never forward credentials through a redirect or emit a body, key or balance.
        response = client.get(
            "https://api.apinex.bond/v1/balance",
            headers={"Authorization": f"Bearer {key}"},
            follow_redirects=False,
            timeout=12,
        )
        if response.status_code != 200:
            return f"http_{response.status_code}"
        body = response.json()
        if not isinstance(body, dict) or "balance_usd" not in body:
            return "invalid_response"
        balance = Decimal(str(body["balance_usd"]))
        if not balance.is_finite():
            return "invalid_response"
        return "ok" if balance > 0 else "no_balance"
    except (ValueError, InvalidOperation):
        return "invalid_response"
    except httpx.HTTPError as error:
        return type(error).__name__


def main() -> int:
    config = load_router_config()
    provider = config.providers["apinex"]
    models = [
        r.model for r in config.routing.capabilities["consumer_tryon"] if r.provider == "apinex"
    ]
    with httpx.Client() as client:
        status = (
            check(client, os.getenv(provider.api_key_env, "")) if provider.enabled else "disabled"
        )
    print(json.dumps({"account": status, "configured_tryon_models": models}))
    return 0 if status == "ok" else 1


if __name__ == "__main__":
    sys.exit(main())
