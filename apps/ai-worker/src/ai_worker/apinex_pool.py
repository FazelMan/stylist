"""Obtain one credential over the private local socket. Never forward via a proxy."""

import os

import httpx


class PoolUnavailableError(Exception):
    pass


def select_key(cents: int) -> str:
    transport = httpx.HTTPTransport(uds=os.environ["APINEX_SOCKET"], trust_env=False)
    try:
        with httpx.Client(transport=transport, trust_env=False, timeout=9) as client:
            response = client.get("http://localhost/select", params={"cents": cents})
            if response.status_code == 200:
                token = response.text
                if 16 <= len(token) <= 512 and all("!" <= c <= "~" for c in token):
                    return token
    except httpx.HTTPError:
        pass
    raise PoolUnavailableError
