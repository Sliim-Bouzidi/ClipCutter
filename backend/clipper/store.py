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
