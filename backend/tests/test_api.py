"""API-level checks for limits, using an in-memory Redis (no worker, no network)."""
import fakeredis
import pytest
from fastapi.testclient import TestClient

from clipper import api, store
from clipper.config import settings


@pytest.fixture()
def client(monkeypatch):
    r = fakeredis.FakeRedis()
    monkeypatch.setattr(store, "get_redis", lambda: r)
    store.put_json("source:" + "a" * 32, {"url": "https://kick.com/x/videos/1", "duration": 5000,
                                           "seekable": True, "title": "t"}, 600, r)
    enqueued = []
    monkeypatch.setattr("rq.Queue.enqueue", lambda self, *a, **k: enqueued.append((a, k)))
    c = TestClient(api.app)
    c.enqueued = enqueued
    c.redis = r
    return c


def job(clips, ip="1.2.3.4"):
    return {"source_id": "a" * 32, "quality": "1080p60", "clips": clips}, {"x-forwarded-for": ip}


def test_version_names_the_build_and_is_never_cached(client):
    r = client.get("/api/version")
    assert r.status_code == 200
    assert r.json() == {"build": api.BUILD_ID}
    assert r.headers["cache-control"] == "no-store"


def test_rejects_bad_url(client):
    r = client.post("/api/probe", json={"url": "https://evil.com/x"})
    assert r.status_code == 400 and "Kick, Twitch and YouTube" in r.json()["detail"]


def test_length_limit(client):
    body, h = job([{"name": "long", "start": "0:00", "end": f"{settings.max_clip_seconds + 1}"}])
    r = client.post("/api/jobs", json=body, headers=h)
    assert r.status_code == 400 and "at most" in r.json()["detail"]


def test_clip_of_exactly_the_maximum_is_accepted_despite_float_rounding(client):
    # With the default 180 s: 324.6 - 144.6 is 180.00000000000003 in floating point, still exactly 3:00.
    body, h = job([{"name": "max", "start": "144.6", "end": f"{144.6 + settings.max_clip_seconds:.1f}"}])
    r = client.post("/api/jobs", json=body, headers=h)
    assert r.status_code == 200, r.text


def test_total_limit(client):
    n = settings.max_job_total_seconds // settings.max_clip_seconds + 1
    clips = [{"start": i * 1000, "end": i * 1000 + settings.max_clip_seconds} for i in range(n)]
    body, h = job(clips)
    r = client.post("/api/jobs", json=body, headers=h)
    assert r.status_code == 400


def test_end_before_start(client):
    body, h = job([{"start": "1:00", "end": "0:30"}])
    assert client.post("/api/jobs", json=body, headers=h).status_code == 400


def test_accepts_and_enqueues(client):
    body, h = job([{"name": "play", "start": "1:00", "end": "1:30"}])
    r = client.post("/api/jobs", json=body, headers=h)
    assert r.status_code == 200, r.text
    assert len(client.enqueued) == 1
    state = client.get(f"/api/jobs/{r.json()['job_id']}").json()
    assert state["status"] == "queued"


def test_concurrency_cap(client):
    body, h = job([{"start": 10, "end": 20}], ip="9.9.9.9")
    codes = [client.post("/api/jobs", json=body, headers=h).status_code
             for _ in range(settings.max_active_jobs_per_ip + 1)]
    assert codes[-1] == 429
    # Another IP is unaffected.
    body, h = job([{"start": 10, "end": 20}], ip="8.8.8.8")
    assert client.post("/api/jobs", json=body, headers=h).status_code == 200


def test_hourly_rate_limit(client, monkeypatch):
    monkeypatch.setattr(api.ratelimit, "acquire_active", lambda r, w: None)
    body, h = job([{"start": 10, "end": 20}], ip="5.5.5.5")
    codes = [client.post("/api/jobs", json=body, headers=h).status_code
             for _ in range(settings.jobs_per_hour_per_ip + 1)]
    assert codes[:-1] == [200] * settings.jobs_per_hour_per_ip
    assert codes[-1] == 429
    r = client.post("/api/jobs", json=body, headers=h)
    assert "Rate limit" in r.json()["detail"] and "Retry-After" in r.headers


def test_download_name_drops_internal_prefix(client, tmp_path, monkeypatch):
    from clipper import signing
    monkeypatch.setattr(api.settings.__class__, "output_dir", property(lambda self: str(tmp_path)))
    (tmp_path / ("c" * 32)).mkdir()
    (tmp_path / ("c" * 32) / "01_Baron steal.mp4").write_bytes(b"x")
    r = client.get(signing.sign("c" * 32, "01_Baron steal.mp4") + "&dl=1")
    assert r.status_code == 200
    assert "Baron%20steal.mp4" in r.headers["content-disposition"] and "01_" not in r.headers["content-disposition"]


def test_signed_file_urls(client, tmp_path, monkeypatch):
    from clipper import signing
    url = signing.sign("b" * 32, "01_x.mp4")
    path, qs = url.split("?")
    tampered = path + "?" + qs.replace("sig=", "sig=0")
    assert client.get(tampered).status_code == 403
    assert client.get(f"/api/files/{'b' * 32}/..%2Fsecret.mp4?exp=9999999999&sig=x").status_code in (403, 404)


def test_dead_job_is_reaped(client):
    body, h = job([{"start": 10, "end": 20}], ip="7.7.7.7")
    job_id = client.post("/api/jobs", json=body, headers=h).json()["job_id"]
    # Simulate a worker that died mid-job: running, heartbeat long ago.
    store.update_json(f"job:{job_id}", conn=client.redis, status="running", beat=store.now() - 600)
    state = client.get(f"/api/jobs/{job_id}").json()
    assert state["status"] == "error" and "restarted" in state["error"]
    assert int(client.redis.get(f"active:{store.ip_hash('7.7.7.7')}") or 0) == 0


def test_live_source_length_grows_after_lookup(client):
    # Looked up 10 minutes ago at 5000 s long and still live: 5000 s + 600 s is valid now.
    store.put_json("source:" + "b" * 32, {"url": "https://kick.com/x/videos/2", "duration": 5000,
                                           "seekable": True, "is_live": True,
                                           "probed_at": store.now() - 600}, 600, client.redis)
    body = {"source_id": "b" * 32, "quality": "1080p60", "clips": [{"start": 5400, "end": 5430}]}
    assert client.post("/api/jobs", json=body, headers={"x-forwarded-for": "4.4.4.4"}).status_code == 200
    body["clips"] = [{"start": 6000, "end": 6030}]  # still in the future
    assert client.post("/api/jobs", json=body, headers={"x-forwarded-for": "4.4.4.5"}).status_code == 400


def test_preview_whole_clip_range(client):
    h = {"x-forwarded-for": "6.6.6.6"}
    base = {"source_id": "a" * 32, "quality": "1080p60", "at": "1:00:00"}
    r = client.post("/api/preview", json={**base, "until": "1:00:34"}, headers=h)
    assert r.status_code == 200, r.text
    args = client.enqueued[-1][0]
    assert args[3] == 3600.0 and args[5] == 3634.0  # at, until
    too_long = client.post("/api/preview", json={**base, "until": "1:10:00"}, headers=h)
    assert too_long.status_code == 400
    only_start = client.post("/api/preview", json=base, headers=h)
    assert only_start.status_code == 200 and client.enqueued[-1][0][5] is None


def test_youtube_live_rejects_starts_older_than_the_window(client):
    # Looked up 60 s ago: window started at 3:00:00 then, so ~3:01:00 (+10 s margin) now.
    store.put_json("source:" + "c" * 32, {"url": "https://www.youtube.com/watch?v=x", "duration": 14400,
                                           "seekable": True, "is_live": True, "youtube_live": True,
                                           "live_window_start": 10800, "stream_start": 1,
                                           "probed_at": store.now() - 60}, 600, client.redis)
    body = {"source_id": "c" * 32, "quality": "1080p60", "clips": [{"start": "2:59:00", "end": "2:59:30"}]}
    r = client.post("/api/jobs", json=body, headers={"x-forwarded-for": "3.3.3.3"})
    assert r.status_code == 400 and "no longer reachable" in r.json()["detail"]
    body["clips"] = [{"start": "3:30:00", "end": "3:30:30"}]
    assert client.post("/api/jobs", json=body, headers={"x-forwarded-for": "3.3.3.4"}).status_code == 200


def test_youtube_live_kept_from_its_start_allows_zero(client):
    # Live 1 h 40 min, looked up 10 min ago, kept from its start: 0:00 is still there (nothing is dropped
    # before the stream outgrows the 12 h YouTube keeps). It used to slide: "start at 10:10 or later".
    store.put_json("source:" + "d" * 32, {"url": "https://www.youtube.com/watch?v=x", "duration": 6000,
                                           "seekable": True, "is_live": True, "youtube_live": True,
                                           "live_window_start": 0, "live_window_keep": 42900, "stream_start": 1,
                                           "probed_at": store.now() - 600}, 600, client.redis)
    body = {"source_id": "d" * 32, "quality": "1080p60", "clips": [{"start": "0:00", "end": "0:30"}]}
    assert client.post("/api/jobs", json=body, headers={"x-forwarded-for": "3.3.4.1"}).status_code == 200
    # A 24/7 stream keeping 12 h, looked up 10 min ago: its first 10 min (+10 s margin) are gone.
    store.put_json("source:" + "e" * 32, {"url": "https://www.youtube.com/watch?v=x", "duration": 360000,
                                           "seekable": True, "is_live": True, "youtube_live": True,
                                           "live_window_start": 360000 - 42900, "live_window_keep": 42900,
                                           "stream_start": 1, "probed_at": store.now() - 600}, 600, client.redis)
    zero = 360000 - 42900
    body = {"source_id": "e" * 32, "quality": "1080p60", "clips": [{"start": zero + 590, "end": zero + 620}]}
    r = client.post("/api/jobs", json=body, headers={"x-forwarded-for": "3.3.4.2"})
    assert r.status_code == 400 and "no longer reachable" in r.json()["detail"]
    body["clips"] = [{"start": zero + 700, "end": zero + 730}]
    assert client.post("/api/jobs", json=body, headers={"x-forwarded-for": "3.3.4.3"}).status_code == 200


def test_last_n_seconds_clip_needs_no_times(client):
    body = {"source_id": "a" * 32, "quality": "1080p60", "clips": [{"name": "Last 30 s", "last": 30}]}
    r = client.post("/api/jobs", json=body, headers={"x-forwarded-for": "2.2.2.2"})
    assert r.status_code == 200, r.text
    state = store.get_json("job:" + r.json()["job_id"], client.redis)
    assert state["clips"][0]["last"] == 30 and state["clips"][0]["start"] is None
    body["clips"] = [{"name": "x"}]  # neither times nor "last"
    assert client.post("/api/jobs", json=body, headers={"x-forwarded-for": "2.2.2.3"}).status_code == 400


def test_health_answers_head_for_uptime_monitors(client):
    # UptimeRobot's free plan checks with HEAD: a 405 there reads as "site down".
    assert client.head("/api/health").status_code == 200
    assert client.get("/api/health").json() == {"ok": True}
