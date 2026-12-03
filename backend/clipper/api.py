"""HTTP API. It validates input and enqueues work; it never downloads anything itself."""
from __future__ import annotations

import hashlib
import os
import re

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field, field_validator
from rq.exceptions import NoSuchJobError
from rq.job import Job, JobStatus
from rq.registry import StartedJobRegistry

from . import monitoring, ratelimit, signing, store, tasks, turnstile, ytdlp
from .config import settings
from .timeparse import TimeError, format_time, parse_time
from .urls import UrlError, parse_url

monitoring.init("api")

app = FastAPI(title="Clip Cutter API", docs_url=None, redoc_url=None, openapi_url=None)


# ---------- helpers ----------

def client_ip(request: Request) -> str:
    header = settings.client_ip_header.lower()
    raw = request.headers.get(header, "")
    if raw:
        # Rightmost entry is the one appended by our own reverse proxy (not spoofable).
        ip = raw.split(",")[-1].strip()
        if ip:
            return ip
    return request.client.host if request.client else "unknown"


def who(request: Request) -> str:
    return store.ip_hash(client_ip(request))


@app.exception_handler(ratelimit.Limited)
async def _limited(_: Request, exc: ratelimit.Limited) -> JSONResponse:
    return JSONResponse({"detail": exc.message, "code": "rate_limited"}, status_code=429,
                        headers={"Retry-After": str(exc.retry_after)})


def busy() -> JSONResponse:
    return JSONResponse({"detail": "We're busy right now: too many clips in the queue. "
                                   "Please try again in a few minutes.", "code": "busy"},
                        status_code=503, headers={"Retry-After": "60"})


# ---------- models ----------

class ProbeIn(BaseModel):
    url: str = Field(max_length=600)


class ClipIn(BaseModel):
    name: str = Field(default="", max_length=80)
    start: str | float | None = None
    end: str | float | None = None
    # "The last N seconds": resolved by the worker from the live edge when the job runs, so the time
    # spent typing or waiting in the queue can't make it miss (YouTube's live window is ~30-60 s).
    last: float | None = Field(default=None, ge=5, le=600)
    combine_with_next: bool = False

    @field_validator("start", "end", mode="before")
    @classmethod
    def _coerce(cls, v):  # noqa: ANN001
        if isinstance(v, str) and len(v) > 20:
            raise ValueError("Invalid time.")
        return v


class JobIn(BaseModel):
    source_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    quality: str = Field(max_length=10)
    clips: list[ClipIn] = Field(min_length=1, max_length=50)
    turnstile_token: str | None = Field(default=None, max_length=4096)


class PreviewIn(BaseModel):
    source_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    at: str | float
    # Optional: preview the whole clip (at .. until), not just the seconds around `at`.
    until: str | float | None = None
    quality: str = Field(max_length=10)


# ---------- routes ----------

# HEAD too: free uptime monitors (UptimeRobot) check with HEAD, and a GET-only route answers it 405.
@app.api_route("/api/health", methods=["GET", "HEAD"])
def health() -> dict:
    store.get_redis().ping()
    return {"ok": True}


def _build_id() -> str:
    """The build this API runs (written into the image by the Dockerfile); "dev" outside one."""
    try:
        with open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "BUILD_ID")) as f:
            return f.read().strip() or "dev"
    except OSError:
        return "dev"


BUILD_ID = _build_id()


@app.get("/api/version")
def version() -> JSONResponse:
    # A deploy that only changes the API leaves the website running as it was: open pages watch this too.
    return JSONResponse({"build": BUILD_ID}, headers={"cache-control": "no-store"})


@app.get("/api/config")
def config() -> dict:
    return {
        "site_name": settings.site_name,
        "contact_email": settings.contact_email,
        "turnstile_site_key": settings.turnstile_site_key if settings.turnstile_enabled else None,
        "limits": {
            "max_clip_seconds": settings.max_clip_seconds,
            "max_job_total_seconds": settings.max_job_total_seconds,
            "max_clips_per_job": settings.max_clips_per_job,
            "jobs_per_hour": settings.jobs_per_hour_per_ip,
            "max_active_jobs": settings.max_active_jobs_per_ip,
            "file_ttl_seconds": settings.file_ttl_seconds,
            "max_height": settings.max_height,
            "max_fps": settings.max_fps,
        },
    }


@app.post("/api/probe")
def create_probe(body: ProbeIn, request: Request) -> dict:
    try:
        parsed = parse_url(body.url)
    except UrlError as exc:
        raise HTTPException(400, str(exc)) from exc
    r = store.get_redis()
    ratelimit.hit(r, "probe", who(request), settings.probes_per_minute_per_ip, 60)
    cache_key = "probecache:" + hashlib.sha256(parsed.url.encode()).hexdigest()
    cached = store.get_json(cache_key, r)
    probe_id = store.new_id()
    if cached:
        store.put_json(f"probe:{probe_id}", {"status": "done", "result": cached}, 600, r)
        return {"probe_id": probe_id}
    q = store.queue(store.PROBE_QUEUE, r)
    if len(q) >= settings.max_queue_size * 2:
        return busy()  # type: ignore[return-value]
    store.put_json(f"probe:{probe_id}", {"status": "queued"}, 600, r)
    q.enqueue(tasks.probe_task, probe_id, parsed.url, cache_key,
              job_timeout=settings.probe_timeout_seconds * 4, result_ttl=0, failure_ttl=300)
    return {"probe_id": probe_id}


@app.get("/api/probe/{probe_id}")
def get_probe(probe_id: str) -> dict:
    if not re.fullmatch(r"[0-9a-f]{32}", probe_id):
        raise HTTPException(404, "Not found")
    data = store.get_json(f"probe:{probe_id}")
    if not data:
        raise HTTPException(404, "Not found")
    return data


def _validate_quality(q: str) -> str:
    try:
        h, fps = ytdlp.parse_quality(q)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return f"{h}p{fps}"


@app.post("/api/preview")
def create_preview(body: PreviewIn, request: Request) -> dict:
    src = store.get_json(f"source:{body.source_id}")
    if not src:
        raise HTTPException(404, "This link expired; paste it again.")
    if not src.get("seekable", True):
        raise HTTPException(400, src.get("notice") or "This source can't be clipped.")
    try:
        at = parse_time(body.at)
    except TimeError as exc:
        raise HTTPException(400, str(exc)) from exc
    duration = store.current_duration(src)
    earliest = store.earliest_start(src)
    if earliest is not None and at < earliest:
        raise HTTPException(400, f"That part of the live stream is no longer reachable on YouTube: preview "
                                 f"from {format_time(earliest)} or later.")
    if duration and at >= duration:
        raise HTTPException(400, "That time is past the end of the video.")
    until = None
    if body.until not in (None, ""):
        try:
            until = parse_time(body.until)
        except TimeError as exc:
            raise HTTPException(400, str(exc)) from exc
        if until <= at:
            until = None
        elif until - at > settings.max_clip_seconds:
            raise HTTPException(400, f"Previews cover at most {settings.max_clip_seconds} s, like a clip.")
        elif duration:
            until = min(until, duration)
    quality = _validate_quality(body.quality)
    r = store.get_redis()
    ratelimit.hit(r, "preview", who(request), settings.previews_per_minute_per_ip, 60)
    q = store.queue(store.PROBE_QUEUE, r)
    if len(q) >= settings.max_queue_size * 2:
        return busy()  # type: ignore[return-value]
    pid = store.new_id()
    store.put_json(f"preview:{pid}", {"status": "queued"}, 900, r)
    span = (until - at) if until else 0
    q.enqueue(tasks.preview_task, pid, body.source_id, at, quality, until,
              job_timeout=int(240 + span * 3), result_ttl=0, failure_ttl=300)
    return {"preview_id": pid}


@app.get("/api/preview/{preview_id}")
def get_preview(preview_id: str) -> dict:
    if not re.fullmatch(r"[0-9a-f]{32}", preview_id):
        raise HTTPException(404, "Not found")
    data = store.get_json(f"preview:{preview_id}")
    if not data:
        raise HTTPException(404, "Not found")
    return data


def validate_clips(clips: list[ClipIn], duration: float | None) -> list[dict]:
    if len(clips) > settings.max_clips_per_job:
        raise HTTPException(400, f"At most {settings.max_clips_per_job} clips per job.")
    out, total = [], 0.0
    for i, c in enumerate(clips, 1):
        label = c.name.strip() or f"Clip {i}"
        if c.last is not None:
            if c.last > settings.max_clip_seconds:
                raise HTTPException(400, f"{label}: clips can be at most {settings.max_clip_seconds} s.")
            total += c.last
            out.append({"name": label[:80], "last": float(c.last), "start": None, "end": None,
                        "combine_with_next": c.combine_with_next and i < len(clips)})
            continue
        if c.start is None or c.end is None:
            raise HTTPException(400, f"{label}: add a start and an end time.")
        try:
            start, end = parse_time(c.start), parse_time(c.end)
        except TimeError as exc:
            raise HTTPException(400, f"{label}: {exc}") from exc
        if end <= start:
            raise HTTPException(400, f"{label}: end must be after start.")
        # Rounded to the millisecond: 324.6 - 144.6 is 180.00000000000003 in floating point, which is 3:00, not more.
        length = round(end - start, 3)
        if length < 0.5:
            raise HTTPException(400, f"{label}: clip is too short.")
        if length > settings.max_clip_seconds:
            raise HTTPException(400, f"{label}: clips can be at most {settings.max_clip_seconds} s "
                                     f"(this one is {length:.0f} s).")
        if duration and start >= duration:
            raise HTTPException(400, f"{label}: start is past the end of the video.")
        if duration and end > duration + 0.5:
            raise HTTPException(400, f"{label}: end is past the end of the video "
                                     f"({duration:.0f} s). For a live stream, wait a bit or re-check the link.")
        total += length
        out.append({"name": label[:80], "start": start, "end": end,
                    "combine_with_next": c.combine_with_next and i < len(clips)})
    if total > settings.max_job_total_seconds:
        raise HTTPException(400, f"Total length is {total:.0f} s; the maximum per job is "
                                 f"{settings.max_job_total_seconds} s.")
    return out


@app.post("/api/jobs")
async def create_job(body: JobIn, request: Request):
    return await start_job(body, request)


async def start_job(body: JobIn, request: Request, captcha: bool = True):
    """Validate and enqueue a cut. `captcha=False` is for the MCP endpoint (agents can't solve one);
    the per-IP limits below apply either way."""
    src = store.get_json(f"source:{body.source_id}")
    if not src:
        raise HTTPException(404, "This link expired; paste it again.")
    if not src.get("seekable", True):
        raise HTTPException(400, src.get("notice") or "This source can't be clipped.")
    quality = _validate_quality(body.quality)
    clips = validate_clips(body.clips, store.current_duration(src))
    earliest = store.earliest_start(src)
    if earliest is not None:
        for c in clips:
            if c["start"] is not None and c["start"] < earliest:
                raise HTTPException(400, f"{c['name']}: that part of the live stream is no longer reachable "
                                         f"on YouTube. Start at {format_time(earliest)} or later, or clip it "
                                         "once the stream ends.")

    ip = client_ip(request)
    if captcha and not await turnstile.verify(body.turnstile_token, ip):
        raise HTTPException(403, "Captcha check failed. Please retry.")

    r = store.get_redis()
    q = store.queue(store.CUT_QUEUE, r)
    in_flight = len(q) + StartedJobRegistry(queue=q).count
    if in_flight >= settings.max_queue_size:
        return busy()
    w = store.ip_hash(ip)
    ratelimit.acquire_active(r, w)
    try:
        ratelimit.hit(r, "jobs", w, settings.jobs_per_hour_per_ip, 3600)
    except ratelimit.Limited:
        ratelimit.release_active(r, w)
        raise

    job_id = store.new_id()
    store.put_json(f"job:{job_id}", {
        "status": "queued", "progress": 0.0, "stage": "Waiting in queue", "created": store.now(),
        "source_id": body.source_id, "quality": quality, "clips": clips, "outputs": [], "who": w,
        "title": src.get("title"),
    }, store.job_ttl(), r)
    try:
        q.enqueue(tasks.cut_task, job_id, job_id=f"cut-{job_id}",
                  job_timeout=settings.job_timeout_seconds, result_ttl=0, failure_ttl=600,
                  on_failure=tasks.on_cut_failure)
    except Exception:
        ratelimit.release_active(r, w)
        raise
    return {"job_id": job_id}


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str) -> dict:
    if not re.fullmatch(r"[0-9a-f]{32}", job_id):
        raise HTTPException(404, "Not found")
    data = store.get_json(f"job:{job_id}")
    if not data:
        raise HTTPException(404, "Job not found or expired.")
    data = _reap_if_dead(job_id, data)
    out = {k: data.get(k) for k in ("status", "progress", "stage", "error", "outputs", "expires_at",
                                    "title", "quality")}
    if data.get("status") == "queued":
        q = store.queue(store.CUT_QUEUE)
        ids = q.get_job_ids()
        rq_id = f"cut-{job_id}"
        out["queue_position"] = ids.index(rq_id) + 1 if rq_id in ids else None
    return out


STALE_AFTER_SECONDS = 120


def _reap_if_dead(job_id: str, data: dict) -> dict:
    """Mark a job as failed if its worker died (restart/crash) so the UI never hangs forever."""
    status = data.get("status")
    if status not in ("queued", "running"):
        return data
    dead = False
    if status == "running" and store.now() - int(data.get("beat") or data.get("created") or 0) > STALE_AFTER_SECONDS:
        dead = True
    else:
        try:
            rq_job = Job.fetch(f"cut-{job_id}", connection=store.get_redis())
            dead = rq_job.get_status(refresh=True) in (JobStatus.FAILED, JobStatus.STOPPED, JobStatus.CANCELED)
        except NoSuchJobError:
            dead = status == "running" or store.now() - int(data.get("created") or 0) > 30
    if not dead:
        return data
    updated = store.update_json(f"job:{job_id}", status="error",
                                error="The server restarted while this clip was being made. Please press Cut again.")
    if data.get("who"):
        ratelimit.release_active(store.get_redis(), data["who"])
    return updated or data


_FILE_RE = re.compile(r"^[\w\- .]{1,100}\.(mp4|jpg)$", re.UNICODE)


@app.get("/api/files/{job_id}/{filename}")
def get_file(job_id: str, filename: str, exp: int, sig: str, dl: int = 0):
    if not re.fullmatch(r"[0-9a-f]{32}", job_id) or not _FILE_RE.match(filename) or ".." in filename:
        raise HTTPException(404, "Not found")
    if not signing.verify(job_id, filename, exp, sig):
        raise HTTPException(403, "This download link has expired.")
    base = os.path.realpath(settings.output_dir)
    path = os.path.realpath(os.path.join(base, job_id, filename))
    if not path.startswith(base + os.sep) or not os.path.isfile(path):
        raise HTTPException(404, "File expired or not found.")
    media = "video/mp4" if filename.endswith(".mp4") else "image/jpeg"
    if dl:
        # Stored as "01_<name>.mp4" (unique per job); the user gets just "<name>.mp4".
        return FileResponse(path, media_type=media, filename=re.sub(r"^\d{2}_", "", filename))
    return FileResponse(path, media_type=media, headers={"Cache-Control": "private, max-age=600"})


# Imported last: the MCP endpoint reuses the routes above.
from .mcp_server import router as _mcp_router  # noqa: E402

app.include_router(_mcp_router)
