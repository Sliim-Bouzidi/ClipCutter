"""Per-IP fixed-window rate limits and concurrency caps in Redis."""
from __future__ import annotations

import redis

from .config import settings


class Limited(Exception):
    def __init__(self, message: str, retry_after: int):
        super().__init__(message)
        self.message = message
        self.retry_after = retry_after


def hit(r: redis.Redis, bucket: str, who: str, limit: int, window: int) -> int:
    """Count one hit; raise Limited when over ``limit`` within ``window`` seconds."""
    if limit <= 0:
        return 0
    key = f"rl:{bucket}:{who}"
    pipe = r.pipeline()
    pipe.incr(key)
    pipe.expire(key, window, nx=True)
    pipe.ttl(key)
    count, _, ttl = pipe.execute()
    if int(count) > limit:
        retry = int(ttl) if ttl and int(ttl) > 0 else window
        raise Limited(_limit_message(bucket, limit, window, retry), retry)
    return int(count)


def _limit_message(bucket: str, limit: int, window: int, retry: int) -> str:
    unit = "hour" if window >= 3600 else "minute"
    what = {"jobs": "cut jobs", "probe": "link lookups", "preview": "previews"}.get(bucket, "requests")
    wait = f"{retry // 60 + 1} min" if retry >= 60 else f"{retry} s"
    return f"Rate limit reached: {limit} {what} per {unit}. Try again in {wait}."


def acquire_active(r: redis.Redis, who: str) -> None:
    key = f"active:{who}"
    count = r.incr(key)
    r.expire(key, settings.job_timeout_seconds * 2)
    if count > settings.max_active_jobs_per_ip:
        r.decr(key)
        raise Limited(f"You already have {settings.max_active_jobs_per_ip} jobs running. "
                      "Wait for one to finish.", 30)


def release_active(r: redis.Redis, who: str) -> None:
    key = f"active:{who}"
    if int(r.decr(key)) <= 0:
        r.delete(key)
