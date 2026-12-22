"""YouTube streams that are still live: clip from the HLS playlist's rolling window.

yt-dlp cannot download part of a YouTube stream while it is live ("This format cannot be partially
downloaded"). YouTube's live HLS playlist, though, lists recent 5-second MPEG-TS segments with
#EXT-X-PROGRAM-DATE-TIME timestamps. How far back the playlist lists depends on who asks: about an hour from
a home connection, only ~30 s from a datacenter IP. But every segment's URL carries its sequence number
(/sq/<n>/), and YouTube still serves older numbers for as long as it keeps the stream (its "DVR", up to ~12 h):
the timestamps burned into a 24/7 stream's picture matched exactly 3 h and 11 h back, from home and from the
Azure server (2026-11-30). So older segments are built from the oldest listed one (extend_back), leaving
out its encoder-session tag (lmt), which changes at every reconnect. So:

  stream clock (what the user types, 0 = stream start) --(stream_start epoch)--> wall-clock time
  --(segment timestamps)--> the segments covering the clip, downloaded and joined into one .ts

The cut pipeline then trims that part exactly, as for any other source, using the part's real start.
Anything older than the window is gone from the live playlist: the user is told to wait for the replay.
"""
from __future__ import annotations

import datetime as dt
import json
import math
import os
import re
import subprocess
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Callable
from urllib.parse import urljoin

from .config import settings

USER_AGENT = "Mozilla/5.0 (compatible; ClipCutter)"
_PDT_RE = re.compile(r"#EXT-X-PROGRAM-DATE-TIME:(\S+)")
_INF_RE = re.compile(r"#EXTINF:([0-9.]+)")
_SQ_RE = re.compile(r"/sq/(\d+)/")
# A segment URL's "lmt" names the broadcaster's encoder session: it changes at every reconnect. It is the value
# of one or two path pairs: /govp/lmt%3D381/ from a home connection, /goap/lmt%3D381/govp/lmt%3D381/ from the
# server. A URL's path is name/value pairs, so the whole pair goes (only the value: 400 Bad Request).
_LMT_RE = re.compile(r"/go[a-z]p/[^/]*lmt%3D\d+[^/]*")

# How long YouTube keeps a live stream for rewinding: 12 hours at most.
DVR_SECONDS = 12 * 3600
# Tried in order when a stream is looked up: how far back it really goes (some keep less, or none).
REACH_TRIES = (DVR_SECONDS - 300, 4 * 3600, 3600)


class LiveWindowError(RuntimeError):
    """User-facing: the requested time is outside what YouTube keeps for this live stream."""


@dataclass(frozen=True)
class Segment:
    uri: str
    duration: float
    start: float  # wall-clock (epoch seconds)

    @property
    def end(self) -> float:
        return self.start + self.duration


def _epoch(value: str) -> float:
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()


def parse_playlist(text: str, base_url: str) -> list[Segment]:
    """Segments of a media playlist, each with its wall-clock start (filled in around the timestamps)."""
    raw: list[list] = []  # [uri, duration, start or None]
    duration: float | None = None
    stamp: float | None = None
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        if m := _PDT_RE.match(line):
            stamp = _epoch(m.group(1))
        elif m := _INF_RE.match(line):
            duration = float(m.group(1))
        elif not line.startswith("#") and duration is not None:
            raw.append([urljoin(base_url, line), duration, stamp])
            duration, stamp = None, None
    known = [i for i, s in enumerate(raw) if s[2] is not None]
    if not known:
        raise LiveWindowError("This live stream's playlist has no timestamps, so it can't be clipped live.")
    first = known[0]
    for i in range(first - 1, -1, -1):
        raw[i][2] = raw[i + 1][2] - raw[i][1]
    for i in range(first + 1, len(raw)):
        if raw[i][2] is None:
            raw[i][2] = raw[i - 1][2] + raw[i - 1][1]
    return [Segment(u, d, t) for u, d, t in raw]


def pick(segments: list[Segment], start: float, end: float) -> list[Segment]:
    """Segments overlapping [start, end] (wall clock), clamped to what the window still holds."""
    if not segments:
        return []
    start = max(start, segments[0].start)
    end = min(end, segments[-1].end)
    return [s for s in segments if s.end > start and s.start < end]


def extend_back(segments: list[Segment], oldest: float) -> list[Segment]:
    """The playlist's segments, preceded by older ones back to `oldest` (wall clock), by sequence number.

    The oldest listed segment's URL has its sequence number; the ones before it are the same URL with a smaller
    number, each one segment duration earlier. Unchanged if the URLs have no sequence number.

    The URL's lmt is left out: it names the encoder session the listed segment came from, and a 24/7 stream's
    encoder reconnects a few times a day. With the listed lmt, every segment from before the last reconnect
    answered 404, so only the minutes since it looked rewindable (11 min of the 12 h YouTube kept, 2026-12-03).
    Without it, YouTube serves any segment it keeps, from any session. The segments' own timestamps advance
    5 s per number across reconnects, as YouTube's player counts.
    """
    if not segments or segments[0].start <= oldest:
        return segments
    first = segments[0]
    m = _SQ_RE.search(first.uri)
    if not m or first.duration <= 0:
        return segments
    sq = int(m.group(1))
    count = min(sq, math.ceil((first.start - oldest) / first.duration))
    uri = _LMT_RE.sub("", first.uri)
    older = [Segment(uri.replace(f"/sq/{sq}/", f"/sq/{sq - k}/", 1), first.duration,
                     first.start - k * first.duration) for k in range(count, 0, -1)]
    return older + segments


def reach(segments: list[Segment], stream_start: float, now: float) -> float:
    """The oldest moment (wall clock) YouTube still serves for this stream, at most ~12 h back.

    YouTube keeps up to 12 h, but a stream can keep less (or nothing, with rewinding off). What's served runs
    unbroken up to now, so the
    oldest served segment is found by bisecting the sequence numbers between the playlist's first segment
    (served) and ~12 h back, trying the usual 12 h / 4 h / 1 h marks first to narrow it down quickly.
    Falls back to what the playlist lists (a stream whose owner turned rewinding off, or URLs without
    sequence numbers).
    """
    def served(seg: Segment) -> bool:
        # Only a 4xx means "not kept". YouTube sometimes answers a kept segment with 503, and one false
        # "not kept" sends the bisection the wrong way: 5xx and timeouts are tried again.
        for _ in range(3):
            try:
                fetch(seg.uri, timeout=15)
                return True
            except urllib.error.HTTPError as exc:
                if exc.code < 500:
                    return False
            except (urllib.error.URLError, OSError):
                pass
        return False

    full = extend_back(segments, max(stream_start, now - REACH_TRIES[0]))
    if full is segments:
        return segments[0].start
    good = len(full) - len(segments)  # index in `full` of the oldest segment known to be served
    if served(full[0]):
        return full[0].start
    bad = 0  # index of the newest segment known not to be served
    for age in REACH_TRIES[1:]:
        i = next((k for k, s in enumerate(full) if s.start >= now - age), good)
        if not bad < i < good:
            continue
        if served(full[i]):
            good = i
            break
        bad = i
    while good - bad > 1:
        mid = (bad + good) // 2
        if served(full[mid]):
            good = mid
        else:
            bad = mid
    return full[good].start


def _opener() -> urllib.request.OpenerDirector:
    handlers = []
    if settings.ytdlp_proxy:
        handlers.append(urllib.request.ProxyHandler({"http": settings.ytdlp_proxy, "https": settings.ytdlp_proxy}))
    return urllib.request.build_opener(*handlers)


def fetch(url: str, timeout: float = 30) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with _opener().open(req, timeout=timeout) as resp:
        return resp.read()


def window(playlist_url: str) -> list[Segment]:
    return parse_playlist(fetch(playlist_url).decode("utf-8", "replace"), playlist_url)


def describe(info: dict) -> dict:
    """From yt-dlp's info for a live YouTube video: when it started and how far back clips can start."""
    hls = [f for f in info.get("formats") or [] if str(f.get("protocol", "")).startswith("m3u8") and f.get("url")]
    if not hls:
        raise LiveWindowError("No live playlist for this stream.")
    smallest = min(hls, key=lambda f: f.get("height") or 10_000)  # same timeline, smallest playlist file
    segments = window(smallest["url"])
    if not segments:
        raise LiveWindowError("The live playlist is empty.")
    stream_start = float(info.get("release_timestamp") or info.get("timestamp") or segments[0].start)
    now = time.time()
    oldest = reach(segments, stream_start, now)
    # Kept back to the stream's start (younger than 12 h): nothing is dropped yet, so the window doesn't slide
    # until the stream outgrows the 12 h. Otherwise what is kept now is all that is kept, and it slides.
    first = extend_back(segments, max(stream_start, now - REACH_TRIES[0]))[0]  # the oldest one reach() tries
    sq = _SQ_RE.search(first.uri)
    from_start = (stream_start > now - REACH_TRIES[0] and oldest <= first.start
                  and (first.start <= stream_start + 1 or (sq is not None and sq.group(1) == "0")))
    return {
        "stream_start": stream_start,
        "position": max(0.0, now - stream_start),  # where the live stream is now, in its own clock
        # Earliest clip-able time now: what YouTube still serves, not just what the playlist lists.
        "window_start": max(0.0, oldest - stream_start),
        "from_start": from_start,
        # How much of the stream YouTube keeps behind the live edge: the oldest moment is the live edge minus this.
        "keep": float(REACH_TRIES[0]) if from_start else now - oldest,
    }


def playlist_urls(page_url: str, quality: str) -> list[str]:
    """Media playlists for the chosen quality: [video, audio], or [muxed] (fresh: URLs are signed and expire).

    YouTube serves live streams as separate video-only and audio-only HLS playlists.
    """
    from . import ytdlp  # local import: ytdlp imports this module

    height, _fps = ytdlp.parse_quality(quality)
    selector = f"bv*[height<={height}][protocol^=m3u8]+ba[protocol^=m3u8]/b[height<={height}][protocol^=m3u8]/bv*+ba/b"
    cmd = ytdlp.base_args() + ["-f", selector, "-g", "--", page_url]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=settings.probe_timeout_seconds, check=False)
    lines = [ln for ln in proc.stdout.splitlines() if ln.startswith("http")]
    if proc.returncode != 0 or not lines:
        raise LiveWindowError(ytdlp.friendly_error(proc.stderr))
    return lines[:2]


def _write(segments: list[Segment], path: str, deadline: float, on_seconds, done: float = 0.0) -> float:
    with open(path, "wb") as f:
        for seg in segments:
            if time.monotonic() > deadline:
                raise LiveWindowError("Timed out downloading the live stream.")
            try:
                f.write(fetch(seg.uri))
            except urllib.error.HTTPError as exc:
                raise LiveWindowError("YouTube no longer has that part of the stream. Pick a later moment, "
                                      "or clip it once the stream ends.") from exc
            done += seg.duration
            if on_seconds:
                on_seconds(done)
    return done


def download(page_url: str, quality: str, stream_start: float, start: float, end: float, out_path: str,
             deadline: float, on_seconds: Callable[[float], None] | None = None) -> float:
    """Download the segments covering [start, end] (stream clock) into one file (video + audio).

    Returns where the file starts, in the stream clock (a segment boundary at or before `start`).
    """
    urls = playlist_urls(page_url, quality)
    # Older than the playlist lists: build the segments back to the start (never past what YouTube keeps).
    segments = extend_back(window(urls[0]), max(stream_start + start, time.time() - DVR_SECONDS))
    chosen = pick(segments, stream_start + start, stream_start + end)
    if not chosen:
        oldest = max(0.0, segments[0].start - stream_start) if segments else 0.0
        raise LiveWindowError(
            "That part isn't in YouTube's live window any more (the oldest reachable time right now is "
            f"{_clock(oldest)}). It can be clipped once the stream ends.")
    span = chosen[-1].end - chosen[0].start
    if len(urls) == 1:  # muxed playlist: the segments are the file
        raw = out_path + ".raw"
        _write(chosen, raw, deadline, on_seconds)
        _repackage(raw, out_path, deadline)
        return chosen[0].start - stream_start

    video, audio = out_path + ".video.ts", out_path + ".audio.ts"
    # Progress: the video is ~90% of the bytes; report half the span per track so the bar stays monotonic.
    half = (lambda t: on_seconds(t / 2)) if on_seconds else None
    _write(chosen, video, deadline, half)
    audio_chosen = pick(extend_back(window(urls[1]), chosen[0].start), chosen[0].start, chosen[-1].end)
    if not audio_chosen:
        raise LiveWindowError("The live stream's audio is missing for that time.")
    _write(audio_chosen, audio, deadline, (lambda t: on_seconds(span / 2 + t / 2)) if on_seconds else None)
    # Each input is shifted to start at 0; put the audio where its timestamps say it belongs.
    _join(video, audio, audio_chosen[0].start - chosen[0].start, out_path, deadline)
    return chosen[0].start - stream_start


def _join(video: str, audio: str, shift: float, out_path: str, deadline: float) -> None:
    """Mux separately downloaded video and audio into one Matroska file (no re-encode), then delete them.

    `shift`: how far the audio starts after the video (seconds).
    """
    cmd = [os.getenv("FFMPEG_BIN", "ffmpeg"), "-hide_banner", "-nostdin", "-loglevel", "error", "-y",
           "-i", video, "-itsoffset", f"{shift:.3f}", "-i", audio, "-map", "0:v:0", "-map", "1:a:0",
           "-c", "copy", "-f", "matroska", out_path]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=max(30.0, deadline - time.monotonic()),
                          check=False)
    for leftover in (video, audio):
        try:
            os.remove(leftover)
        except OSError:
            pass
    if proc.returncode != 0:
        raise LiveWindowError("Couldn't join the stream's video and audio.")


def _repackage(raw: str, out_path: str, deadline: float) -> None:
    """Put joined segments into one Matroska file (no re-encode), then delete them.

    Raw segments have no index: seeking in them, ffmpeg could miss the keyframe before the asked time and start
    at the next one, so a clip opened on up to 2 s of frozen picture.
    """
    cmd = [os.getenv("FFMPEG_BIN", "ffmpeg"), "-hide_banner", "-nostdin", "-loglevel", "error", "-y",
           "-i", raw, "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy", "-f", "matroska", out_path]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=max(30.0, deadline - time.monotonic()),
                          check=False)
    try:
        os.remove(raw)
    except OSError:
        pass
    if proc.returncode != 0:
        raise LiveWindowError("The download came back damaged. Try again in a moment.")


_MAP_RE = re.compile(r'#EXT-X-MAP:.*URI="([^"]+)"')


def parse_offsets(text: str, base_url: str) -> tuple[list[Segment], str | None]:
    """A playlist that starts at the beginning of the stream (an archive or live replay).

    Each segment's `start` is the sum of the durations before it (seconds from the stream's start).
    Also returns the fMP4 initialization segment's URL, if the playlist has one.
    """
    segments: list[Segment] = []
    init: str | None = None
    t, duration = 0.0, None
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        if m := _MAP_RE.match(line):
            init = urljoin(base_url, m.group(1))
        elif m := _INF_RE.match(line):
            duration = float(m.group(1))
        elif not line.startswith("#") and duration is not None:
            segments.append(Segment(urljoin(base_url, line), duration, t))
            t += duration
            duration = None
    return segments, init


def download_archive(page_url: str, quality: str, start: float, end: float, out_path: str, deadline: float,
                     on_seconds: Callable[[float], None] | None = None) -> float:
    """Kick/Twitch replays, still live or finished: download only the segments covering [start, end].

    While the stream is live its playlist is open (no #EXT-X-ENDLIST), so ffmpeg can't seek in it: it reads from
    the start in real time, and a clip near the live end never arrives. Returns where the file starts (seconds).
    """
    urls = playlist_urls(page_url, quality)
    tracks = []
    for url in urls:
        segments, init = parse_offsets(fetch(url).decode("utf-8", "replace"), url)
        tracks.append((segments, init))
    video_segments, video_init = tracks[0]
    chosen = pick(video_segments, start, end)
    if not chosen:
        raise LiveWindowError("That part of the stream isn't published yet. Try again in a minute.")

    def write(segs: list[Segment], init: str | None, path: str, report) -> None:
        if init:
            with open(path, "wb") as f:
                f.write(fetch(init))
            with open(path + ".body", "wb"):
                pass
            _write(segs, path + ".body", deadline, report)
            with open(path, "ab") as f, open(path + ".body", "rb") as body:
                f.write(body.read())
            os.remove(path + ".body")
        else:
            _write(segs, path, deadline, report)

    if len(tracks) == 1:
        raw = out_path + ".raw"
        write(chosen, video_init, raw, on_seconds)
        _repackage(raw, out_path, deadline)
        return chosen[0].start
    span = chosen[-1].end - chosen[0].start
    video, audio = out_path + ".video", out_path + ".audio"
    write(chosen, video_init, video, (lambda t: on_seconds(t / 2)) if on_seconds else None)
    audio_segments, audio_init = tracks[1]
    audio_chosen = pick(audio_segments, chosen[0].start, chosen[-1].end)
    write(audio_chosen, audio_init, audio, (lambda t: on_seconds(span / 2 + t / 2)) if on_seconds else None)
    _join(video, audio, audio_chosen[0].start - chosen[0].start if audio_chosen else 0.0, out_path, deadline)
    return chosen[0].start


_PIECE_SQ_RE = re.compile(r"[?&/]sq[=/](\d+)")


def pieces(fmt: dict, total: float | None = None) -> list[Segment]:
    """A just-ended YouTube stream's format as its numbered pieces, each with its start (seconds from 0).

    Every piece lasts the format's target duration (2 s on YouTube); piece n starts at n times that. Without
    a target duration, the video's length is shared evenly between the pieces.
    """
    frags = fmt.get("fragments") or []
    if not frags:
        return []
    size = float(fmt.get("target_duration") or 0) or (float(total) / len(frags) if total else 0.0)
    if size <= 0:
        raise LiveWindowError("Couldn't tell how long this replay's pieces are.")
    out = []
    for i, frag in enumerate(frags):
        m = _PIECE_SQ_RE.search(frag.get("url") or "")
        n = int(m.group(1)) if m else i
        out.append(Segment(frag["url"], float(frag.get("duration") or size), n * size))
    return out


def post_live_formats(page_url: str, quality: str) -> tuple[list[dict], float | None] | None:
    """The formats yt-dlp picks for a YouTube stream that just ended, and its length, if YouTube still
    serves them as numbered pieces ([video, audio] or [muxed]). None once it is a normal video again.
    """
    from . import ytdlp  # local import: ytdlp imports this module

    cmd = ytdlp.base_args() + ytdlp.format_args(quality, h264=True) + ["-J", "--", page_url]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                              timeout=settings.probe_timeout_seconds, check=False)
    except subprocess.TimeoutExpired as exc:
        raise LiveWindowError("YouTube took too long to answer. Try again in a minute.") from exc
    if proc.returncode != 0:
        raise LiveWindowError(ytdlp.friendly_error(proc.stderr))
    try:
        info = json.loads(proc.stdout)
    except ValueError as exc:
        raise LiveWindowError("Couldn't read this video's details from YouTube.") from exc
    formats = info.get("requested_formats") or [info]
    if not all(f.get("fragments") for f in formats):
        return None
    return formats, info.get("duration")


def download_post_live(page_url: str, quality: str, start: float, end: float, out_path: str, deadline: float,
                       on_seconds: Callable[[float], None] | None = None) -> float | None:
    """A YouTube stream that just ended ("post_live"): download only the pieces covering [start, end].

    Until YouTube finishes building the replay (an hour or more), it serves the video only as numbered
    2-second pieces. yt-dlp's --download-sections hands ffmpeg the bare format URL, which isn't a playable
    file then, so the cut came out empty. Returns where the file starts (seconds), or None if YouTube now
    serves a normal video (then the usual download works).
    """
    found = post_live_formats(page_url, quality)
    if found is None:
        return None
    formats, total = found
    chosen = pick(pieces(formats[0], total), start, end)
    if not chosen:
        raise LiveWindowError("That part of the video isn't available yet. Try again in a few minutes.")
    if len(formats) == 1:
        _write(chosen, out_path, deadline, on_seconds)
        return chosen[0].start
    span = chosen[-1].end - chosen[0].start
    video, audio = out_path + ".video", out_path + ".audio"
    _write(chosen, video, deadline, (lambda t: on_seconds(t / 2)) if on_seconds else None)
    audio_chosen = pick(pieces(formats[1], total), chosen[0].start, chosen[-1].end)
    if not audio_chosen:
        raise LiveWindowError("This video's audio is missing for that time.")
    _write(audio_chosen, audio, deadline, (lambda t: on_seconds(span / 2 + t / 2)) if on_seconds else None)
    _join(video, audio, audio_chosen[0].start - chosen[0].start, out_path, deadline)
    return chosen[0].start


def bounds(page_url: str, quality: str, stream_start: float) -> tuple[float, float]:
    """(oldest, newest) reachable moments right now, in the stream clock."""
    segments = window(playlist_urls(page_url, quality)[0])
    if not segments:
        raise LiveWindowError("The live playlist is empty.")
    return segments[0].start - stream_start, segments[-1].end - stream_start


def _clock(seconds: float) -> str:
    s = int(seconds)
    return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}"
