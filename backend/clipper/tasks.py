"""RQ tasks executed by the worker containers (never inside API requests)."""
from __future__ import annotations

import logging
import os
import shutil
import threading
import time

from . import pipeline, ratelimit, signing, store, youtube_live, ytdlp
from .config import settings
from .urls import UrlError

try:
    from rq.timeouts import JobTimeoutException
except ImportError:  # pragma: no cover
    class JobTimeoutException(Exception):  # type: ignore[no-redef]
        pass

log = logging.getLogger("clipper.tasks")

SOURCE_TTL = 3 * 3600


def _job_key(job_id: str) -> str:
    return f"job:{job_id}"


THUMB_TIMEOUT = 45


def _thumb_quality(qualities: list[str]) -> str:
    """The rendition to grab a thumbnail frame from: the smallest that is still 720p (sharp in the card,
    a 2 s section is a couple of MB), else the largest there is."""
    def height(q: str) -> int:
        return int(q.split("p", 1)[0]) if q.split("p", 1)[0].isdigit() else 0
    sharp = [q for q in qualities if height(q) >= ytdlp.THUMB_H]
    if sharp:
        return min(sharp, key=height)
    return max(qualities, key=height) if qualities else "360p30"


def _stream_thumbnail(source_id: str, data: dict) -> str | None:
    """No thumbnail from the site (e.g. Kick live replays): grab a frame from the stream itself."""
    duration = data.get("duration")
    at = min(duration * 0.2, 600.0) if duration else 60.0
    quality = _thumb_quality(data.get("qualities") or [])
    work = os.path.join(settings.work_dir, f"th_{source_id}")
    os.makedirs(work, exist_ok=True)
    try:
        sec = pipeline.Section(start=at, end=at + 2, offset=0.5, length=0.5)
        part, part_start = pipeline.download_part(data["url"], quality, sec, work, "th", THUMB_TIMEOUT, live=data)
        out_dir = os.path.join(settings.output_dir, source_id)
        os.makedirs(out_dir, exist_ok=True)
        pipeline.run(pipeline.preview_args(part, max(0.0, sec.start + sec.offset - part_start),
                                           os.path.join(out_dir, "thumb.jpg"), width=ytdlp.THUMB_W), 30)
        return signing.sign(source_id, "thumb.jpg")
    except Exception:  # noqa: BLE001 - a missing thumbnail must never fail the lookup
        log.warning("stream thumbnail failed for %s", data.get("url"), exc_info=True)
        return None
    finally:
        shutil.rmtree(work, ignore_errors=True)


def probe_task(probe_id: str, url: str, cache_key: str) -> None:
    key = f"probe:{probe_id}"
    try:
        src = ytdlp.probe(url)
        source_id = store.new_id()
        data = src.to_dict()
        # When the length was measured: a live stream's replay keeps growing after this.
        data["probed_at"] = store.now()
        if not data.get("thumbnail") and data.get("seekable"):
            store.put_json(key, {"status": "running", "stage": "Grabbing a thumbnail from the stream"}, 600)
            data["thumbnail"] = _stream_thumbnail(source_id, data)
        store.put_json(f"source:{source_id}", data, SOURCE_TTL)
        # source_key: stable per link (unlike source_id, which is per lookup), so the page can tell
        # a clip was already cut from this video even after looking the link up again.
        result = {"source_id": source_id, "source_key": cache_key.rsplit(":", 1)[-1][:16],
                  **{k: v for k, v in data.items() if k != "url"}}
        store.put_json(key, {"status": "done", "result": result}, 600)
        # Live sources change every second; cache them briefly.
        store.put_json(cache_key, result, 20 if src.is_live else 300)
    except (ytdlp.SourceError, UrlError) as exc:
        store.put_json(key, {"status": "error", "error": str(exc)}, 600)
    except Exception:  # noqa: BLE001
        log.exception("probe failed")
        store.put_json(key, {"status": "error", "error": "Couldn't read this link."}, 600)


PREVIEW_PAD = 8.0


def preview_task(preview_id: str, source_id: str, at: float, quality: str, until: float | None = None) -> None:
    """A playable preview so the user can scrub to the exact moments: the whole clip (at-8 s .. until+8 s)
    or, without `until`, the 16 s around `at`.

    It uses the same quality as the cut: renditions of one stream are not time-aligned (Kick's 480p
    ran ~2 s off its 1080p60), while one rendition is consistent whatever the section start. So
    "preview time t" maps to "base + t" in exactly the clock the cut uses.
    """
    key = f"preview:{preview_id}"
    work = os.path.join(settings.work_dir, f"pv_{preview_id}")
    os.makedirs(work, exist_ok=True)
    try:
        src = store.get_json(f"source:{source_id}")
        if not src:
            raise pipeline.PipelineError("This link expired; paste it again.")
        end = until if until and until > at else at
        sec = pipeline.plan_section(at, end, available_length(src, quality), pad=PREVIEW_PAD)
        span = sec.end - sec.start
        part, part_start = pipeline.download_part(src["url"], quality, sec, work, "pv", 120 + span * 2, live=src)
        out_dir = os.path.join(settings.output_dir, preview_id)
        os.makedirs(out_dir, exist_ok=True)
        pipeline.run(pipeline.proxy_args(part, os.path.join(out_dir, "preview.mp4")), 60 + span * 2)
        pipeline.run(pipeline.preview_args(part, max(0.0, at - part_start), os.path.join(out_dir, "poster.jpg")), 30)
        span = pipeline.media_summary(os.path.join(out_dir, "preview.mp4"))["duration"]
        store.put_json(key, {
            "status": "done", "at": at, "until": until, "base": part_start, "span": round(span, 3),
            "url": signing.sign(preview_id, "preview.mp4"),
            "poster": signing.sign(preview_id, "poster.jpg"),
        }, 900)
    except pipeline.PipelineError as exc:
        store.put_json(key, {"status": "error", "error": _short(str(exc))}, 900)
    except Exception:  # noqa: BLE001
        log.exception("preview failed")
        store.put_json(key, {"status": "error", "error": "Preview failed."}, 900)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _short(msg: str) -> str:
    msg = msg.strip().splitlines()[-1] if msg.strip() else "Failed."
    return msg[:300]


# The live replay of Kick/Twitch is published a little behind our estimate of the stream's length.
LIVE_EDGE_MARGIN = 10


def available_length(src: dict, quality: str) -> float | None:
    """How much of the source can be downloaded right now.

    Kick/Twitch still live: what the replay playlist really holds (it lags the live player by a varying
    amount); asking past it makes the download wait for seconds that don't exist yet. Others: as known.
    """
    if src.get("is_live") and not src.get("youtube_live"):
        published = ytdlp.published_length(src["url"], quality)
        if published:
            return published - 2
        length = store.current_duration(src)
        return length - LIVE_EDGE_MARGIN if length else None
    return store.current_duration(src)


def resolve_last(clips: list[dict], src: dict, quality: str, available: float | None = None) -> list[dict]:
    """Turn "the last N seconds" clips into real times, from the live edge as it is right now."""
    if not any(c.get("last") for c in clips):
        return clips
    if src.get("youtube_live") and src.get("stream_start"):
        try:
            oldest, edge = youtube_live.bounds(src["url"], quality, float(src["stream_start"]))
        except youtube_live.LiveWindowError as exc:
            raise pipeline.PipelineError(str(exc)) from exc
        edge -= 0.5
    else:
        oldest = 0.0
        edge = available if available is not None else (available_length(src, quality) or 0.0)
    out = []
    for c in clips:
        if c.get("last"):
            end = max(0.0, edge)
            start = max(oldest, end - float(c["last"]))
            if end - start < 1:
                raise pipeline.PipelineError("Nothing recent enough to clip yet; try again in a few seconds.")
            c = {**c, "start": round(start, 3), "end": round(end, 3)}
        out.append(c)
    return out


def _poster(job_id: str, out_dir: str, fname: str, duration: float) -> dict:
    """A still from the clip ("01_name.jpg"): the share page's poster and its link preview image.

    Best effort: a clip without one still works, so a failure here never fails the job.
    """
    jpg = fname[:-4] + ".jpg"
    try:
        pipeline.run(pipeline.preview_args(os.path.join(out_dir, fname), min(1.0, duration / 3),
                                           os.path.join(out_dir, jpg), width=1280), 30)
        return {"poster": signing.sign(job_id, jpg)}
    except Exception:  # noqa: BLE001
        log.warning("poster for %s/%s failed", job_id, fname, exc_info=True)
        return {}


def cut_task(job_id: str) -> None:
    key = _job_key(job_id)
    r = store.get_redis()
    job = store.get_json(key)
    if not job:
        return
    work = os.path.join(settings.work_dir, job_id)
    out_dir = os.path.join(settings.output_dir, job_id)
    os.makedirs(work, exist_ok=True)
    os.makedirs(out_dir, exist_ok=True)
    deadline = time.monotonic() + settings.job_timeout_seconds - 15
    # Heartbeat: lets the API detect a job whose worker died (restart, OOM, crash).
    stop_beat = threading.Event()

    def _beat() -> None:
        while not stop_beat.wait(10):
            store.update_json(key, beat=store.now())

    store.update_json(key, beat=store.now())
    threading.Thread(target=_beat, daemon=True).start()
    try:
        src = store.get_json(f"source:{job['source_id']}")
        if not src:
            raise pipeline.PipelineError("This link expired; paste it again.")
        available = available_length(src, job["quality"])
        resolved = resolve_last(job["clips"], src, job["quality"], available)
        if resolved is not job["clips"]:
            store.update_json(key, clips=resolved)
        clips = [pipeline.Clip(c["name"], c["start"], c["end"], c.get("combine_with_next", False),
                               flexible_start=bool(c.get("last")))
                 for c in resolved]
        groups = pipeline.group_clips(clips)
        outputs = []
        store.update_json(key, status="running", stage="Starting", progress=0.0)
        for gi, group in enumerate(groups):
            label = " + ".join(c.name for c in group)

            def progress(frac: float, gi=gi, label=label) -> None:
                overall = (gi + frac) / len(groups)
                stage = "Downloading" if frac < 0.5 else "Encoding"
                # Throttle Redis writes a little.
                if frac in (0.0, 0.5, 1.0) or int(overall * 200) != getattr(progress, "_last", -1):
                    progress._last = int(overall * 200)  # type: ignore[attr-defined]
                    store.update_json(key, progress=round(overall, 4),
                                      stage=f"{stage} {gi + 1}/{len(groups)}: {label}"[:200])

            name = pipeline.safe_filename(group[0].name if len(group) == 1 else
                                          "_".join(c.name for c in group), f"clip_{gi + 1}")
            fname = f"{gi + 1:02d}_{name}.mp4"
            summary = pipeline.cut_group(src["url"], job["quality"], available, group, work,
                                         os.path.join(out_dir, fname), deadline, progress, f"g{gi}", live=src)
            outputs.append({
                "name": label, "file": fname,
                "url": signing.sign(job_id, fname),
                "size": os.path.getsize(os.path.join(out_dir, fname)),
                **{k: summary[k] for k in ("width", "height", "fps", "duration", "has_audio")},
                **_poster(job_id, out_dir, fname, summary["duration"]),
            })
            store.update_json(key, outputs=outputs)
        store.update_json(key, status="done", progress=1.0, stage="Done", outputs=outputs,
                          expires_at=store.now() + settings.file_ttl_seconds)
    except JobTimeoutException:
        store.update_json(key, status="error", error="The job took too long and was stopped.")
        shutil.rmtree(out_dir, ignore_errors=True)
    except pipeline.PipelineError as exc:
        store.update_json(key, status="error", error=_short(str(exc)))
        shutil.rmtree(out_dir, ignore_errors=True)
    except Exception:  # noqa: BLE001
        log.exception("cut failed")
        store.update_json(key, status="error", error="Processing failed.")
        shutil.rmtree(out_dir, ignore_errors=True)
    finally:
        stop_beat.set()
        shutil.rmtree(work, ignore_errors=True)
        if job.get("who"):
            ratelimit.release_active(r, job["who"])


def on_cut_failure(job, connection, type_, value, traceback) -> None:  # noqa: ANN001
    """RQ failure callback (e.g. the hard job timeout killed the task)."""
    job_id = job.args[0] if job.args else None
    if not job_id:
        return
    data = store.get_json(_job_key(job_id))
    if data and data.get("status") not in ("done", "error"):
        store.update_json(_job_key(job_id), status="error", error="The job took too long and was stopped.")
        if data.get("who"):
            ratelimit.release_active(store.get_redis(), data["who"])
    shutil.rmtree(os.path.join(settings.work_dir, job_id), ignore_errors=True)
