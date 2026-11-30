"""MCP endpoint (Streamable HTTP, stateless, JSON responses) so AI agents can cut clips.

Served at /api/mcp (and /mcp through Caddy or the web app). It only wraps the HTTP routes in api.py:
same validation, same per-IP limits, same queue. The one difference is that it skips the captcha.
"""
from __future__ import annotations

import asyncio
import json
import time

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from pydantic import ValidationError

from . import api, ratelimit, store
from .config import settings

router = APIRouter()

PROTOCOL_VERSIONS = ("2025-06-18", "2025-03-26", "2024-11-05")
PROBE_WAIT_SECONDS = 90
JOB_WAIT_SECONDS = 30

INSTRUCTIONS = (
    "Clip Cutter cuts exact clips from Kick, Twitch and YouTube links (VODs, replays and live streams) "
    "and returns MP4 download links and a share link (the clip's page on the site) for each clip. Call probe_video first to see the title, length and qualities, "
    "then cut_clip with start/end times, then get_clip_status until status is 'done'. Times are seconds "
    "or h:mm:ss. Download and share links expire after about an hour."
)

_CLIP_PROPS = {
    "start": {"type": ["string", "number"], "description": "Start time: seconds, m:ss or h:mm:ss (e.g. \"1:02:03\")."},
    "end": {"type": ["string", "number"], "description": "End time, same formats as start."},
    "name": {"type": "string", "description": "Optional file name for the clip."},
}

TOOLS = [
    {
        "name": "probe_video",
        "description": "Look up a Kick, Twitch or YouTube link: title, duration (seconds), whether it is live, "
                       "and the qualities it can be cut in (e.g. 1080p60).",
        "inputSchema": {"type": "object", "required": ["url"], "properties": {
            "url": {"type": "string", "description": "A Kick, Twitch or YouTube video, VOD, clip or live stream link."},
        }},
        "annotations": {"readOnlyHint": True, "openWorldHint": True},
    },
    {
        "name": "cut_clip",
        "description": "Cut one clip (start/end) or several (clips) from a link. Returns a clip_id; the result is "
                       "returned directly if it finishes within ~30 s, otherwise call get_clip_status.",
        "inputSchema": {"type": "object", "required": ["url"], "properties": {
            "url": {"type": "string", "description": "A Kick, Twitch or YouTube link."},
            **_CLIP_PROPS,
            "clips": {
                "type": "array", "description": "Several clips from the same link (instead of start/end).",
                "items": {"type": "object", "properties": {
                    **_CLIP_PROPS,
                    "last": {"type": "number", "description": "Live streams only: the last N seconds (5-600) "
                                                              "instead of start/end."},
                    "combine_with_next": {"type": "boolean", "description": "Join this clip and the next "
                                                                            "into one file."},
                }},
            },
            "quality": {"type": "string", "description": "e.g. 1080p60, 720p30. Defaults to the best available "
                                                         "(see probe_video)."},
        }},
        "annotations": {"readOnlyHint": False, "destructiveHint": False, "openWorldHint": True},
    },
    {
        "name": "get_clip_status",
        "description": "Status of a cut started with cut_clip. Waits up to ~30 s for it to finish. When status is "
                       "'done', 'files' holds each clip's MP4 download_url and share_url (its page on the site, to share).",
        "inputSchema": {"type": "object", "required": ["clip_id"], "properties": {
            "clip_id": {"type": "string", "description": "The clip_id returned by cut_clip."},
        }},
        "annotations": {"readOnlyHint": True, "openWorldHint": False},
    },
]


class ToolError(Exception):
    pass


def _base_url(request: Request) -> str:
    if settings.public_base_url:
        return settings.public_base_url.rstrip("/")
    proto = request.headers.get("x-forwarded-proto", request.url.scheme).split(",")[0].strip()
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",")[0].strip()
    return f"{proto}://{host}" if host else str(request.base_url).rstrip("/")


def _abs(request: Request, url: str | None) -> str | None:
    return _base_url(request) + url if url and url.startswith("/") else url


def _check(resp):  # noqa: ANN001, ANN202
    """The routes answer 'busy' with a JSONResponse instead of raising."""
    if isinstance(resp, JSONResponse):
        raise ToolError(json.loads(resp.body).get("detail", "Busy. Try again in a few minutes."))
    return resp


async def _probe(url: str, request: Request) -> dict:
    probe_id = _check(api.create_probe(api.ProbeIn(url=url), request))["probe_id"]
    deadline = time.monotonic() + PROBE_WAIT_SECONDS
    while time.monotonic() < deadline:
        data = store.get_json(f"probe:{probe_id}") or {}
        if data.get("status") == "done":
            return data["result"]
        if data.get("status") == "error" or not data:
            raise ToolError(data.get("error") or "Couldn't read this link.")
        await asyncio.sleep(0.5)
    raise ToolError("Looking up this link took too long. Try again.")


async def probe_video(args: dict, request: Request) -> dict:
    src = await _probe(str(args.get("url", "")), request)
    keys = ("site", "title", "uploader", "duration", "is_live", "seekable", "qualities", "notice", "thumbnail")
    out = {k: src.get(k) for k in keys if src.get(k) is not None}
    if out.get("thumbnail"):
        out["thumbnail"] = _abs(request, out["thumbnail"])
    out["limits"] = {"max_clip_seconds": settings.max_clip_seconds,
                     "max_total_seconds": settings.max_job_total_seconds,
                     "max_clips": settings.max_clips_per_job}
    return out


async def _status(job_id: str, request: Request, wait: float) -> dict:
    if not isinstance(job_id, str):
        raise ToolError("clip_id must be a string.")
    deadline = time.monotonic() + wait
    while True:
        try:
            data = api.get_job(job_id.strip())
        except HTTPException as exc:
            raise ToolError("Unknown or expired clip_id." if exc.status_code == 404 else exc.detail) from exc
        if data.get("status") in ("done", "error") or time.monotonic() >= deadline:
            break
        await asyncio.sleep(1)
    out = {"clip_id": job_id, "status": data.get("status"), "title": data.get("title"),
           "quality": data.get("quality")}
    if data.get("status") in ("queued", "running"):
        out.update(progress=round(data.get("progress") or 0, 2), stage=data.get("stage"))
        if data.get("queue_position"):
            out["queue_position"] = data["queue_position"]
        out["next"] = "Call get_clip_status again."
    if data.get("error"):
        out["error"] = data["error"]
    if data.get("status") == "done":
        out["files"] = [{
            "name": o.get("name"),
            "download_url": _abs(request, o["url"] + "&dl=1"),
            # The clip's own page on the site (watch, download, share), the link people share.
            "share_url": _abs(request, f"/c/{job_id.strip()}/{i}"),
            **{k: o.get(k) for k in ("duration", "width", "height", "fps", "size")},
        } for i, o in enumerate(data.get("outputs") or [], start=1)]
        if data.get("expires_at"):
            out["expires_in_seconds"] = max(0, int(data["expires_at"]) - store.now())
    return out


async def cut_clip(args: dict, request: Request) -> dict:
    clips = args.get("clips")
    if not clips:
        clips = [{k: args[k] for k in ("start", "end", "name") if args.get(k) is not None}]
    if not isinstance(clips, list):
        raise ToolError("clips must be a list.")
    src = await _probe(str(args.get("url", "")), request)
    quality = args.get("quality") or (src.get("qualities") or ["1080p60"])[0]
    try:
        body = api.JobIn(source_id=src["source_id"], quality=str(quality), clips=clips)
    except ValidationError as exc:
        raise ToolError("Invalid clips: " + "; ".join(e["msg"] for e in exc.errors())) from exc
    job_id = _check(await api.start_job(body, request, captcha=False))["job_id"]
    return await _status(job_id, request, JOB_WAIT_SECONDS)


async def get_clip_status(args: dict, request: Request) -> dict:
    return await _status(args.get("clip_id"), request, JOB_WAIT_SECONDS)


HANDLERS = {"probe_video": probe_video, "cut_clip": cut_clip, "get_clip_status": get_clip_status}


async def _call_tool(params: dict, request: Request) -> dict:
    handler = HANDLERS.get(params.get("name"))
    if not handler:
        raise LookupError(f"Unknown tool: {params.get('name')}")
    try:
        result, error = await handler(params.get("arguments") or {}, request), False
    except HTTPException as exc:
        result, error = {"error": exc.detail}, True
    except ratelimit.Limited as exc:
        result, error = {"error": exc.message, "retry_after_seconds": exc.retry_after}, True
    except ToolError as exc:
        result, error = {"error": str(exc)}, True
    return {"content": [{"type": "text", "text": json.dumps(result, ensure_ascii=False)}],
            "structuredContent": result, "isError": error}


async def _handle(msg: dict, request: Request) -> dict | None:
    method, params, mid = msg.get("method"), msg.get("params") or {}, msg.get("id")
    if mid is None:  # a notification (e.g. notifications/initialized): nothing to answer
        return None
    try:
        if method == "initialize":
            asked = params.get("protocolVersion")
            result = {
                "protocolVersion": asked if asked in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0],
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "clip-cutter", "title": settings.site_name, "version": "1.0.0"},
                "instructions": INSTRUCTIONS,
            }
        elif method == "ping":
            result = {}
        elif method == "tools/list":
            result = {"tools": TOOLS}
        elif method == "tools/call":
            result = await _call_tool(params, request)
        else:
            return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"Method not found: {method}"}}
    except LookupError as exc:
        return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32602, "message": str(exc)}}
    return {"jsonrpc": "2.0", "id": mid, "result": result}


@router.post("/api/mcp")
async def mcp(request: Request):
    if not settings.mcp_enabled:
        raise HTTPException(404, "Not found")
    try:
        payload = await request.json()
    except ValueError:
        return JSONResponse({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}},
                            status_code=400)
    messages = payload if isinstance(payload, list) else [payload]
    replies = [r for m in messages if isinstance(m, dict) and (r := await _handle(m, request))]
    if not replies:
        return Response(status_code=202)
    return JSONResponse(replies if isinstance(payload, list) else replies[0])


@router.get("/api/mcp")
@router.delete("/api/mcp")
def mcp_no_stream() -> Response:
    # Stateless server: no server-initiated stream and no sessions to end.
    return Response(status_code=405, headers={"Allow": "POST"})
