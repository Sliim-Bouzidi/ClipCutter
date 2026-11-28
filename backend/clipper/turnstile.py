"""Optional Cloudflare Turnstile verification (enabled when both keys are set)."""
from __future__ import annotations

import httpx

from .config import settings

VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"


async def verify(token: str | None, ip: str | None) -> bool:
    if not settings.turnstile_enabled:
        return True
    if not token:
        return False
    data = {"secret": settings.turnstile_secret_key, "response": token}
    if ip:
        data["remoteip"] = ip
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.post(VERIFY_URL, data=data)
            return bool(resp.json().get("success"))
    except (httpx.HTTPError, ValueError):
        return False
