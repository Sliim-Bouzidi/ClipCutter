"""Redis-backed state. Every key has a TTL: nothing about users outlives the files."""
from __future__ import annotations

import hashlib
import hmac
import json
import time
import uuid
from functools import lru_cache

import redis
from rq import Queue

from .config import settings

PROBE_QUEUE = "probe"
CUT_QUEUE = "cut"


@lru_cache(maxsize=1)
def get_redis() -> redis.Redis:
    return redis.Redis.from_url(settings.redis_url, decode_responses=False)


def queue(name: str, conn: redis.Redis | None = None) -> Queue:
    return Queue(name, connection=conn or get_redis())


def new_id() -> str:
    return uuid.uuid4().hex


def ip_hash(ip: str) -> str:
    """Rate-limit keys use a keyed hash, so raw IPs are never written to Redis."""
    return hmac.new(settings.secret_key.encode(), ip.encode(), hashlib.sha256).hexdigest()[:32]


def put_json(key: str, value: dict, ttl: int, conn: redis.Redis | None = None) -> None:
    (conn or get_redis()).set(key, json.dumps(value), ex=ttl)


def get_json(key: str, conn: redis.Redis | None = None) -> dict | None:
    raw = (conn or get_redis()).get(key)
    return json.loads(raw) if raw else None


def update_json(key: str, conn: redis.Redis | None = None, **fields) -> dict | None:
    r = conn or get_redis()
    current = get_json(key, r)
    if current is None:
        return None
    current.update(fields)
    ttl = r.ttl(key)
    r.set(key, json.dumps(current), ex=ttl if ttl and ttl > 0 else settings.file_ttl_seconds)
    return current


def job_ttl() -> int:
    return settings.file_ttl_seconds + 600


def now() -> int:
    return int(time.time())


def current_duration(src: dict) -> float | None:
    """Length of a source now. A live replay keeps growing after the lookup measured it."""
    duration = src.get("duration")
    if duration and src.get("is_live") and src.get("probed_at"):
        return duration + max(0, now() - int(src["probed_at"]))
    return duration


def earliest_start(src: dict) -> float | None:
    """YouTube, still live: the oldest time its window still holds, or None.

    Never before the window's start at lookup. YouTube keeps `live_window_keep` seconds behind the live edge, so
    once the edge is further past it than that, the oldest time moves forward with the edge (+10 s margin). A
    stream younger than 12 h is kept from its start: 0:00 stays reachable until it outgrows the 12 h.
    """
    if not (src.get("youtube_live") and src.get("live_window_start") is not None and src.get("probed_at")):
        return None
    start = float(src["live_window_start"])
    position = current_duration(src)
    keep = src.get("live_window_keep")
    if keep is None or not position:  # looked up before keep was recorded: what was kept then, sliding
        return start + max(0, now() - int(src["probed_at"])) + 10
    return max(start, position - float(keep) + 10)
