"""Short-lived HMAC-signed download URLs."""
from __future__ import annotations

import hashlib
import hmac
import time
from urllib.parse import quote

from .config import settings


def _sig(job_id: str, filename: str, exp: int) -> str:
    msg = f"{job_id}/{filename}/{exp}".encode()
    return hmac.new(settings.secret_key.encode(), msg, hashlib.sha256).hexdigest()[:40]


def sign(job_id: str, filename: str, ttl: int | None = None) -> str:
    exp = int(time.time()) + (ttl or settings.file_ttl_seconds)
    return f"/api/files/{job_id}/{quote(filename)}?exp={exp}&sig={_sig(job_id, filename, exp)}"


def verify(job_id: str, filename: str, exp: int, sig: str) -> bool:
    if exp < int(time.time()):
        return False
    return hmac.compare_digest(_sig(job_id, filename, exp), sig or "")
