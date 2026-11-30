"""The MCP endpoint: protocol basics and that it goes through the same checks as the site."""
import hashlib

import fakeredis
import pytest
from fastapi.testclient import TestClient

from clipper import api, mcp_server, store
from clipper.config import settings

URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
H = {"x-forwarded-for": "5.6.7.8", "host": "clip-cutter.test", "x-forwarded-proto": "https"}


@pytest.fixture()
def client(monkeypatch):
    r = fakeredis.FakeRedis()
    monkeypatch.setattr(store, "get_redis", lambda: r)
    monkeypatch.setattr(mcp_server, "JOB_WAIT_SECONDS", 0)
    # A link looked up before: the probe is answered from the cache, no worker needed.
    src = {"source_id": "a" * 32, "title": "t", "duration": 5000, "seekable": True, "qualities": ["720p60"]}
    store.put_json("probecache:" + hashlib.sha256(URL.encode()).hexdigest(), src, 600, r)
    store.put_json("source:" + "a" * 32, {"url": URL, "duration": 5000, "seekable": True, "title": "t"}, 600, r)
    enqueued = []
    monkeypatch.setattr("rq.Queue.enqueue", lambda self, *a, **k: enqueued.append((a, k)))
    c = TestClient(api.app)
    c.enqueued = enqueued
    return c


def rpc(client, method, params=None, mid=1):
    r = client.post("/api/mcp", json={"jsonrpc": "2.0", "id": mid, "method": method, "params": params or {}},
                    headers=H)
    assert r.status_code == 200
    return r.json()


def call(client, name, args):
    return rpc(client, "tools/call", {"name": name, "arguments": args})["result"]


def test_handshake_and_tools(client):
    init = rpc(client, "initialize", {"protocolVersion": "2025-06-18"})["result"]
    assert init["protocolVersion"] == "2025-06-18" and "tools" in init["capabilities"]
    note = client.post("/api/mcp", json={"jsonrpc": "2.0", "method": "notifications/initialized"})
    assert note.status_code == 202
    names = [t["name"] for t in rpc(client, "tools/list")["result"]["tools"]]
    assert names == ["probe_video", "cut_clip", "get_clip_status"]
    assert client.get("/api/mcp").status_code == 405


def test_probe(client):
    res = call(client, "probe_video", {"url": URL})
    assert not res["isError"] and res["structuredContent"]["title"] == "t"
    assert res["structuredContent"]["limits"]["max_clip_seconds"] == settings.max_clip_seconds


def test_cut_uses_best_quality_and_queues(client):
    res = call(client, "cut_clip", {"url": URL, "start": "1:00", "end": "1:30"})
    assert not res["isError"], res
    out = res["structuredContent"]
    assert out["status"] == "queued" and out["quality"] == "720p60"
    assert len(client.enqueued) == 1


def test_cut_respects_limits(client):
    res = call(client, "cut_clip", {"url": URL, "start": 0, "end": settings.max_clip_seconds + 5})
    assert res["isError"] and "at most" in res["structuredContent"]["error"]
    res = call(client, "cut_clip", {"url": "https://evil.com/x", "start": 0, "end": 5})
    assert res["isError"]


def test_status_gives_absolute_download_links(client):
    job_id = call(client, "cut_clip", {"url": URL, "start": 0, "end": 10})["structuredContent"]["clip_id"]
    store.update_json(f"job:{job_id}", status="done", expires_at=store.now() + 600, outputs=[
        {"name": "Clip 1", "url": f"/api/files/{job_id}/01_a.mp4?exp=1&sig=x", "duration": 10}])
    out = call(client, "get_clip_status", {"clip_id": job_id})["structuredContent"]
    assert out["files"][0]["download_url"] == f"https://clip-cutter.test/api/files/{job_id}/01_a.mp4?exp=1&sig=x&dl=1"
    # And the clip's page on the site, the link to share.
    assert out["files"][0]["share_url"] == f"https://clip-cutter.test/c/{job_id}/1"


def test_unknown_method(client):
    assert rpc(client, "nope")["error"]["code"] == -32601
