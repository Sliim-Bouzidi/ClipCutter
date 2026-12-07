"""Daily check against the real sites, run on the server: does clipping still work?

The tests use recorded answers from YouTube, Twitch and Kick, so they can't see a site change how it answers.
That is what broke live YouTube on 2026-12-03 (a new URL tag, and other URLs from a datacenter than from home),
and every test still passed. This does what a user does, from the server's own connection: look up a link and
download a few seconds of it, for each kind of source. It also checks the disk has room for cuts.

    python -m clipper.canary      prints one line per check; exits 1 if any failed

.github/workflows/canary.yml runs it every day and opens a GitHub issue when it fails (closed when it passes).
Twitch and Kick replays expire, so it takes a big channel's newest finished one each time.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Callable

from . import pipeline, ytdlp
from .config import settings
from .pipeline import Clip

# A YouTube video that has been up since 2005.
YOUTUBE_VIDEO = "https://www.youtube.com/watch?v=jNQXAC9IVRw"
# 24/7 live channels: their /live address is whatever they stream now. The first one live is used.
YOUTUBE_LIVE = ("https://www.youtube.com/@LofiGirl/live",)
# Channels that stream most days: their newest finished replay is used.
TWITCH_CHANNELS = ("zackrawrr", "shroud", "xqc")
KICK_CHANNELS = ("xqc", "amouranth", "adinross")

QUALITY = "360p30"
DISK_MAX_USED = 0.80  # fail above this share of the data disk in use
REWIND_MIN_HOURS = 6.0  # a 24/7 YouTube stream must offer at least this much (YouTube keeps ~12 h)


class CheckFailed(RuntimeError):
    pass


def _json(args: list[str], url: str) -> dict:
    proc = subprocess.run(ytdlp.base_args() + args + ["-J", "--", url], capture_output=True, text=True,
                          encoding="utf-8", errors="replace", timeout=settings.probe_timeout_seconds, check=False)
    if proc.returncode != 0:
        raise CheckFailed(f"yt-dlp: {proc.stderr.strip()[-300:]}")
    return json.loads(proc.stdout)


def _download(src: ytdlp.SourceInfo, start: float, length: float) -> str:
    """Cut [start, start + length] of a looked-up source as a user's cut does (download + encode to the MP4);
    describe the file that came out."""
    work = tempfile.mkdtemp(prefix="canary-", dir=settings.work_dir if os.path.isdir(settings.work_dir) else None)
    try:
        out = os.path.join(work, "clip.mp4")
        clip = Clip(name="canary", start=start, end=start + length)
        # The whole source, as every cut passes it (tasks.py): the downloader picks its path from it.
        pipeline.cut_group(src.url, QUALITY, src.duration, [clip], work, out, time.monotonic() + 240,
                           lambda _: None, "canary", live=src.to_dict())
        info = pipeline.media_summary(out)
        if not info["has_audio"]:
            raise CheckFailed(f"the clip has no audio ({info['width']}x{info['height']})")
        if abs(info["duration"] - length) > 0.5:
            raise CheckFailed(f"the clip lasts {info['duration']:.2f} s, not {length:.0f} s")
        return f"{info['duration']:.2f} s clip, {info['width']}x{info['height']} with audio"
    finally:
        shutil.rmtree(work, ignore_errors=True)


def check_disk() -> str:
    usage = shutil.disk_usage(settings.data_dir)
    used = usage.used / usage.total
    text = f"{used:.0%} used, {usage.free / 1e9:.1f} GB free"
    if used > DISK_MAX_USED:
        raise CheckFailed(f"the disk is nearly full: {text}. Cuts fail when it fills up.")
    return text


def check_youtube_video() -> str:
    src = ytdlp.probe(YOUTUBE_VIDEO)
    if not src.seekable:
        raise CheckFailed(src.notice or "not clippable")
    return _download(src, 5.0, 3.0)


def check_youtube_live() -> str:
    errors = []
    for channel in YOUTUBE_LIVE:
        try:
            watch = _json([], channel).get("webpage_url")
        except CheckFailed as exc:
            errors.append(f"{channel}: {exc}")
            continue
        src = ytdlp.probe(watch)
        if not (src.youtube_live and src.duration and src.live_window_start is not None):
            raise CheckFailed(f"{watch}: not clippable live: {src.notice}")
        rewind = (src.duration - src.live_window_start) / 3600
        if rewind < REWIND_MIN_HOURS:
            raise CheckFailed(f"{watch}: only {rewind:.1f} h of rewind (YouTube keeps ~12 h)")
        # Near the oldest moment: the segments built back by sequence number, not the listed ones.
        back = src.duration - (src.live_window_start + 600)
        got = _download(src, src.live_window_start + 600, 6.0)
        return f"{rewind:.1f} h of rewind; from {back / 3600:.1f} h back: {got} ({watch})"
    raise CheckFailed("no 24/7 test channel is live: " + "; ".join(errors))


def _newest_finished(listing_url: str) -> str | None:
    """A recent replay that is surely finished. Not the newest: Twitch's list doesn't say whether that one is
    still being written, and an open playlist downloads in real time (it hung the check on 2026-12-03)."""
    entries = _json(["--flat-playlist", "--playlist-items", "1:6"], listing_url).get("entries") or []
    done = next((e for e in entries[1:] if not e.get("is_live") and e.get("live_status") != "is_live"
                 and (e.get("duration") or 0) > 1200), None)
    return done and str(done["id"])


def _check_replays(channels: tuple[str, ...], listing: Callable[[str], str], video: Callable[[str, str], str]) -> str:
    errors = []
    for channel in channels:
        try:
            vid = _newest_finished(listing(channel))
        except CheckFailed as exc:
            errors.append(f"{channel}: {exc}")
            continue
        if not vid:
            errors.append(f"{channel}: no finished replay")
            continue
        url = video(channel, vid)
        src = ytdlp.probe(url)
        if not src.seekable:
            raise CheckFailed(f"{url}: {src.notice or 'not clippable'}")
        return f"{_download(src, 600.0, 3.0)} ({url})"
    raise CheckFailed("no test channel has a replay: " + "; ".join(errors))


def check_twitch_vod() -> str:
    return _check_replays(TWITCH_CHANNELS,
                          lambda ch: f"https://www.twitch.tv/{ch}/videos?filter=archives&sort=time",
                          lambda ch, vid: f"https://www.twitch.tv/videos/{vid.lstrip('v')}")


def check_kick_vod() -> str:
    return _check_replays(KICK_CHANNELS, lambda ch: f"https://kick.com/{ch}/videos",
                          lambda ch, vid: f"https://kick.com/{ch}/videos/{vid}")


CHECKS: list[tuple[str, Callable[[], str]]] = [
    ("Disk space", check_disk),
    ("YouTube video", check_youtube_video),
    ("YouTube live (24/7, far back)", check_youtube_live),
    ("Twitch replay", check_twitch_vod),
    ("Kick replay", check_kick_vod),
]


def main() -> int:
    failed = 0
    for name, check in CHECKS:
        began = time.monotonic()
        try:
            result, ok = check(), True
        except Exception as exc:  # noqa: BLE001 - report every failure, keep checking the rest
            result, ok = f"{type(exc).__name__}: {exc}", False
            failed += 1
        print(f"- {'✅' if ok else '❌'} **{name}** ({time.monotonic() - began:.0f} s): {result}", flush=True)
    print(f"\n{len(CHECKS) - failed} of {len(CHECKS)} checks passed.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
