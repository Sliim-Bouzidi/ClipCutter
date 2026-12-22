"""Thin wrapper around the yt-dlp CLI.

Everything is passed as an argument list (no shell). Users can only influence
the canonical URL (rebuilt by clipper.urls), times (floats) and a quality
picked from an allow-list; no free-form yt-dlp options are ever accepted.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import unicodedata
from dataclasses import dataclass, field

from . import youtube_live
from .config import settings
from .urls import ParsedUrl, parse_url

YTDLP_BIN = os.getenv("YTDLP_BIN", "yt-dlp")


class SourceError(RuntimeError):
    """User-facing problem with a source (offline, private, not seekable…)."""


LOGIN_COOKIES = {"SID", "__Secure-1PSID", "__Secure-3PSID", "LOGIN_INFO"}


def _cookie_dir() -> str:
    return os.path.join(settings.data_dir, "cookies")


def _logged_in(path: str) -> bool:
    """True when a cookies.txt still holds the YouTube login (Google deletes it when it ends the session)."""
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            names = {ln.split("\t")[5] for ln in f if ln.count("\t") >= 6 and "youtube.com" in ln.split("\t")[0]}
    except OSError:
        return False
    return bool(names & LOGIN_COOKIES)


def _atomic_copy(src: str, dst: str) -> None:
    tmp = f"{dst}.{os.getpid()}.tmp"
    shutil.copyfile(src, tmp)
    os.chmod(tmp, 0o600)
    os.replace(tmp, dst)


def _save_back(runs: str, jar: str, seed: str) -> None:
    """Fold the cookies finished yt-dlp runs saved into the shared jar, newest last.

    Each run gets its own copy with mtime 0; yt-dlp rewrites it when it exits, so a newer mtime means
    the run is over. Its cookies (with whatever Google rotated) become the jar if they are newer and
    still logged in. Runs started from older exported cookies are ignored (names carry the seed). A
    rename claims a file, so two processes never handle the same one.
    """
    try:
        entries = sorted(os.scandir(runs), key=lambda e: e.stat().st_mtime)
    except OSError:
        return
    now = time.time()
    for e in entries:
        if not e.name.endswith(".txt"):
            continue
        try:
            st = e.stat()
            if not e.name.startswith(f"run-{seed}-"):  # from cookies that were replaced since
                if now - st.st_ctime > 86400:
                    os.remove(e.path)
                continue
            if st.st_mtime < 1:  # still running (or never saved): drop after a day
                if now - st.st_ctime > 86400:
                    os.remove(e.path)
                continue
            claimed = e.path + ".claim"
            os.rename(e.path, claimed)
        except OSError:
            continue
        try:
            jar_mtime = os.path.getmtime(jar) if os.path.exists(jar) else 0
            if st.st_mtime >= jar_mtime and _logged_in(claimed):
                _atomic_copy(claimed, jar)
                os.utime(jar, (st.st_mtime, st.st_mtime))
        except OSError:
            pass
        finally:
            try:
                os.remove(claimed)
            except OSError:
                pass


def cookies_copy() -> str | None:
    """A private, writable copy of the latest YouTube cookies for one yt-dlp run, or None.

    Google rotates login cookies as they are used and ends the session when an old set comes back.
    So the cookies live in one jar on the data volume (kept across deploys and restarts): every run
    starts from the jar and its saved cookies go back into it. The configured file (written from the
    YTDLP_COOKIES secret on each deploy, mounted read-only) only reseeds the jar when its content
    changes, i.e. when new cookies were exported. Cookies are scoped by domain: only sent to YouTube.
    """
    src = settings.ytdlp_cookies_file
    if not src or not os.path.isfile(src):
        return None
    base = _cookie_dir()
    runs = os.path.join(base, "runs")
    jar = os.path.join(base, "jar.txt")
    seed_mark = os.path.join(base, "seed.sha256")
    try:
        os.makedirs(runs, mode=0o700, exist_ok=True)
        with open(src, "rb") as f:
            digest = hashlib.sha256(f.read()).hexdigest()
        try:
            with open(seed_mark, encoding="ascii") as f:
                known = f.read().strip()
        except OSError:
            known = ""
        if known != digest or not os.path.exists(jar):
            _atomic_copy(src, jar)
            with open(seed_mark + ".tmp", "w", encoding="ascii") as f:
                f.write(digest)
            os.replace(seed_mark + ".tmp", seed_mark)
        else:
            _save_back(runs, jar, digest[:12])
        fd, dst = tempfile.mkstemp(prefix=f"run-{digest[:12]}-", suffix=".txt", dir=runs)
        os.close(fd)
        shutil.copyfile(jar, dst)
        os.chmod(dst, 0o600)
        os.utime(dst, (0, 0))
    except OSError:
        return None
    return dst


def base_args() -> list[str]:
    args = [YTDLP_BIN, "--ignore-config", "--no-warnings", "--no-playlist", "--no-cache-dir",
            "--socket-timeout", "20", "--retries", "3", "--fragment-retries", "5"]
    if settings.ytdlp_proxy:
        args += ["--proxy", settings.ytdlp_proxy]
    cookies = cookies_copy()
    if cookies:
        args += ["--cookies", cookies]
    if settings.ytdlp_extra_sleep:
        args += ["--sleep-requests", str(settings.ytdlp_extra_sleep)]
    return args


def _run_json(extra: list[str], url: str, timeout: int) -> dict:
    cmd = base_args() + extra + ["-J", "--", url]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8",
                              errors="replace", timeout=timeout, check=False)
    except subprocess.TimeoutExpired as exc:
        raise SourceError("The site took too long to answer. Try again in a minute.") from exc
    if proc.returncode != 0:
        raise SourceError(friendly_error(proc.stderr))
    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise SourceError("Couldn't read the video information.") from exc


def friendly_error(stderr: str) -> str:
    text = (stderr or "").lower()
    if "sign in to confirm" in text or "not a bot" in text:
        return ("YouTube is blocking this server (bot check). The site owner needs to configure "
                "yt-dlp cookies or a proxy.")
    # The country that counts is this server's, not the visitor's: the video may well play in their browser.
    if ("available in your country" in text or "available from your location" in text
            or "blocked it in your country" in text or "geo restriction" in text or "geo-restrict" in text):
        return "This video is blocked in our server's country. Try running Clip Cutter on your own PC."
    if "http error 403" in text or "forbidden" in text:
        return "The site refused the request (403). It may be blocking this server; try again later."
    if "http error 429" in text or "too many requests" in text:
        return "The site is rate-limiting this server. Try again in a few minutes."
    if "private" in text:
        return "This video is private."
    if "members-only" in text or "subscriber" in text or "join this channel" in text:
        return "This video is for subscribers/members only."
    if "is offline" in text or "not currently live" in text or "is not live" in text:
        return "This channel is not live right now. Paste a video (VOD) link instead."
    if "unavailable" in text or "404" in text or "does not exist" in text or "not found" in text:
        return "Video not found. Check the link."
    if "age" in text and "confirm" in text:
        return "This video is age-restricted and can't be processed."
    lines = [ln for ln in (stderr or "").splitlines() if ln.startswith("ERROR")]
    return (lines[-1][:300] if lines else "Couldn't process this link.")


@dataclass
class SourceInfo:
    site: str
    url: str  # URL actually used for downloading (may differ from the pasted one)
    title: str
    duration: float | None
    is_live: bool
    seekable: bool
    thumbnail: str | None
    uploader: str | None
    qualities: list[str] = field(default_factory=list)
    notice: str | None = None
    # YouTube, still live: clipped from the HLS window (youtube_live.py), in the stream's own clock.
    youtube_live: bool = False
    stream_start: float | None = None  # epoch seconds
    live_window_start: float | None = None  # earliest clip-able time at lookup
    # How far behind the live edge YouTube keeps (seconds): the earliest clip-able time is never before
    # live_window_start, and moves forward once the live edge is more than this past it.
    live_window_keep: float | None = None
    # Still live, when the replay's length isn't known (Kick): when the stream went live (epoch seconds), so the
    # page can show how long it has been live. Display only: the clip clock is the replay's.
    live_since: float | None = None
    # YouTube, just ended: served only as numbered pieces until the replay is built (youtube_live.py).
    youtube_post_live: bool = False
    # Optional "pick on video" in the page: which player can show this source, and what it needs.
    #   youtube: YouTube's embedded player (video_id)   twitch: Twitch's embedded player (video_id, a VOD)
    #   hls: the page's own player on an HLS stream from the site's CDN (stream_url; Kick allows it, Twitch not)
    #   file: the page's own player on a plain video file (stream_url; clips: a <video> needs no permission)
    player: str | None = None
    video_id: str | None = None
    stream_url: str | None = None

    def to_dict(self) -> dict:
        return self.__dict__.copy()


# Quality classes as sites name them (YouTube's 144p ... 4320p; Twitch/Kick also use 160p, 540p, 900p).
STANDARD_CLASSES = (144, 160, 240, 360, 480, 540, 720, 900, 1080, 1440, 2160, 4320)


def quality_class(f: dict) -> int | None:
    """The "1080" in "1080p" for a video format, named the way YouTube names it.

    A stream's pixel height is not its quality name: a 2:1 upload's 1080p is 1920x960, a portrait 1080p is
    1080x1920. YouTube says the name in format_note; otherwise it is the larger of the short side and the
    height a 16:9 frame of the same width would have, snapped to the nearest standard class.
    """
    m = re.match(r"(\d{3,4})p", str(f.get("format_note") or ""))
    if m:
        return int(m.group(1))
    w, h = f.get("width"), f.get("height")
    if not h:
        return None
    size = max(min(w, h), round(max(w, h) * 9 / 16)) if w else h
    return min(STANDARD_CLASSES, key=lambda c: abs(c - size))


def quality_list(formats: list[dict]) -> list[str]:
    """Distinct "<class>p<fps>" labels available (1080p30, 720p60...), capped at MAX_HEIGHT/MAX_FPS."""
    seen: set[tuple[int, int]] = set()
    for f in formats or []:
        if f.get("vcodec") == "none":
            continue
        q = quality_class(f)
        if not q or q > settings.max_height:
            continue
        fps = int(round(f.get("fps") or 30))
        fps = 60 if fps > 40 else 30
        seen.add((q, min(fps, settings.max_fps)))
    return [f"{h}p{fps}" for h, fps in sorted(seen, reverse=True)]


def parse_quality(label: str) -> tuple[int, int]:
    """Validate a quality label ("<height>p<fps>"); returns (height, fps) capped at MAX_HEIGHT/MAX_FPS.

    Any real height is allowed (videos come in sizes like 428p or 960p, not only 720/1080); the value is
    only ever used as a number in yt-dlp's format filter.
    """
    m = re.fullmatch(r"(\d{2,4})p(\d{2})", str(label).strip().lower())
    if not m:
        raise ValueError("Invalid quality.")
    h, fps = int(m.group(1)), int(m.group(2))
    if not 100 <= h <= 4320 or fps not in (24, 25, 30, 48, 50, 60):
        raise ValueError("Invalid quality.")
    return min(h, settings.max_height), min(fps, settings.max_fps)


def published_length(url: str, quality: str) -> float | None:
    """Seconds of a live replay that actually exist right now (sum of its HLS playlist), or None.

    Kick's and Twitch's replays of a stream that is still live are published behind the live player,
    by a varying amount. Asking for seconds that don't exist yet makes the download wait for them.
    """
    cmd = base_args() + format_args(quality) + ["-g", "--", url]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=settings.probe_timeout_seconds,
                              check=False)
        first = next((ln for ln in proc.stdout.splitlines() if ln.startswith("http")), None)
        if proc.returncode != 0 or not first:
            return None
        text = youtube_live.fetch(first).decode("utf-8", "replace")
    except (OSError, subprocess.SubprocessError):
        return None
    if not text.startswith("#EXTM3U"):
        return None
    total = sum(float(x) for x in re.findall(r"#EXTINF:([0-9.]+)", text))
    return total or None


def format_args(quality: str, h264: bool = False) -> list[str]:
    h, fps = parse_quality(quality)
    # The quality is a class name ("1080p"), not a pixel height: YouTube names its formats (format_note), so
    # take that class exactly (a 2:1 video's 1080p is 960 px tall). Elsewhere fall back to the height. Then
    # prefer the requested fps. yt-dlp's "res" is the short side, so -S res also lands portrait videos on the
    # right size.
    # Codec: yt-dlp's own order (AV1 > VP9 > H.264), the sharpest of YouTube's files at the same size: every
    # clip is re-encoded anyway, so the source codec only matters for how much detail it brings. Measured on a
    # 1080p60 YouTube video against its 4K version (VMAF): AV1 94.7, VP9 94.1, H.264 93.8. But SDR only: HDR
    # files come first otherwise, and they'd come out washed out (the output is 8-bit SDR, nothing tone-maps).
    # h264: for paths that join raw pieces of the file (a just-ended YouTube stream), only proven with H.264.
    note = f"[format_note^={h}p]"
    selector = f"bv*{note}+ba/b{note}/bv*[height<={h}]+ba/b[height<={h}]/bv*+ba/b"
    codec = ",vcodec:h264" if h264 else ""
    return ["-f", selector, "-S", f"res:{h},fps:{fps},hdr:sdr{codec},acodec:aac"]


# The card's thumbnail: up to ~600 CSS px wide on phones, 256 on desktop; 1280x720 stays sharp on 2x screens.
THUMB_W, THUMB_H = 1280, 720


def _sized_thumb(url: str | None) -> str | None:
    """A thumbnail URL at the card's size: fills Twitch's size templates, skips placeholders."""
    if not url or "404_processing" in url:  # Twitch's "still processing" image, not the video
        return None
    for template in ("%{width}x%{height}", "{width}x{height}"):
        url = url.replace(template, f"{THUMB_W}x{THUMB_H}")
    return url


def _thumb(info: dict) -> str | None:
    """The site's own thumbnail, preferring a 1280x720 one when the site lists it, else the largest."""
    thumbs = [t for t in info.get("thumbnails") or [] if _sized_thumb(t.get("url"))]
    exact = next((t for t in thumbs if f"{THUMB_W}x{THUMB_H}" in t["url"]
                  or (t.get("width"), t.get("height")) == (THUMB_W, THUMB_H)), None)
    if exact:
        return _sized_thumb(exact["url"])
    if _sized_thumb(info.get("thumbnail")):
        return _sized_thumb(info["thumbnail"])
    # yt-dlp lists thumbnails worst to best.
    return _sized_thumb(thumbs[-1]["url"]) if thumbs else None


def kick_live_thumb(info: dict) -> str | None:
    """Kick's live preview of the channel (what its own site shows), 720p: yt-dlp has no thumbnail for
    a live replay. Only right while the channel is live: a past broadcast would show today's stream."""
    cid = str(info.get("channel_id") or "")
    return f"https://web.kick.com/api/v1/channels/{cid}/thumbnail.jpeg?height={THUMB_H}" if cid.isdigit() else None


def clean_title(title: str) -> str:
    """Drop decoration streamers put in front of titles (🔴, ●, |, -...) so the card reads cleanly."""
    t = (title or "").strip()
    while t and (unicodedata.category(t[0]) in ("So", "Sk", "Cf", "Zs", "Mn") or t[0] in "●•◉|-–—:~*"):
        t = t[1:].lstrip()
    return t or (title or "").strip()


def _info_to_source(parsed: ParsedUrl, info: dict, url: str, notice: str | None = None) -> SourceInfo:
    live = bool(info.get("is_live")) or info.get("live_status") == "is_live"
    return SourceInfo(
        site=parsed.site,
        url=url,
        title=clean_title(info.get("title") or info.get("fulltitle") or "Untitled")[:300],
        duration=float(info["duration"]) if info.get("duration") else None,
        is_live=live,
        seekable=True,
        thumbnail=_thumb(info),
        uploader=info.get("uploader") or info.get("channel"),
        qualities=quality_list(info.get("formats") or []),
        notice=notice,
        **_player_fields(parsed, info),
    )


# A clip file for the page's own player: the same quality people see on the site (up to 1080p). Clips are
# short (a 30 s 1080p clip is ~25 MB), and the player streams it as it plays.
FILE_PREVIEW_HEIGHT = 1080


# Kick's HLS in the page's player: one quality, light enough for a phone.
HLS_PREVIEW_HEIGHT = 720


def _light(formats: list[dict], limit: int = FILE_PREVIEW_HEIGHT) -> dict | None:
    """The best format at or under `limit` (else the smallest)."""
    if not formats:
        return None
    height = lambda f: f.get("height") or 0  # noqa: E731 - unknown height (a Kick clip's only stream): fits
    fits = [f for f in formats if height(f) <= limit]
    return max(fits, key=height) if fits else min(formats, key=height)


def _portrait(f: dict) -> bool:
    """Twitch also offers clips cropped to vertical ("portrait-720"): not the video as it was streamed."""
    w, h = f.get("width"), f.get("height")
    return str(f.get("format_id", "")).startswith("portrait") or bool(w and h and w < h)


def _player_fields(parsed: ParsedUrl, info: dict) -> dict:
    """How the page can play this source to pick times on it ({} when no player can).

    YouTube and Twitch videos play in their own embeds. Otherwise the page's player: on a plain video file
    (clips; any site, a <video> may play another site's file) or on Kick's HLS (one quality: its CDN allows other sites).
    Twitch's HLS can't be played that way (no CORS), hence its embed for replays and live.
    """
    if parsed.site == "youtube" and info.get("id"):
        return {"player": "youtube", "video_id": str(info["id"])}
    if parsed.site == "twitch" and parsed.kind == "vod" and parsed.video_id:
        return {"player": "twitch", "video_id": parsed.video_id}
    # Anything with picture (not audio-only); a plain file must also have sound (a muxed file, like clips).
    formats = [f for f in info.get("formats") or [] if f.get("url") and f.get("vcodec") != "none"]
    formats = [f for f in formats if not _portrait(f)]
    files = [f for f in formats if f.get("protocol") in ("https", "http") and f.get("acodec") != "none"]
    if (best := _light(files)) is not None:
        return {"player": "file", "stream_url": best["url"]}
    hls = [f for f in formats if str(f.get("protocol", "")).startswith("m3u8")]
    if parsed.site == "kick" and hls:
        # One quality's playlist (720p or under), not the master: Kick's master playlist (web.kick.com) only
        # answers kick.com and localhost with CORS, so the site's own page couldn't load it, while each quality's
        # playlist and its segments (Kick's CDN) allow any site.
        return {"player": "hls", "stream_url": _light(hls, HLS_PREVIEW_HEIGHT)["url"]}
    return {}


def probe(raw_url: str) -> SourceInfo:
    """Resolve a pasted URL into a seekable source, handling live channels."""
    parsed = parse_url(raw_url)
    t = settings.probe_timeout_seconds

    if parsed.site == "kick" and parsed.kind == "channel":
        return _probe_kick_channel(parsed, t)
    if parsed.site == "twitch" and parsed.kind == "channel":
        return _probe_twitch_channel(parsed, t)

    info = _run_json([], parsed.url, t)
    src = _info_to_source(parsed, info, info.get("webpage_url") or parsed.url)
    if parsed.site == "youtube" and src.is_live:
        # yt-dlp cannot cut a range out of a live YouTube stream, but its HLS playlist keeps the last
        # ~60 minutes with timestamps: youtube_live.py clips from that window.
        try:
            live = youtube_live.describe(info)
            src.youtube_live = True
            src.stream_start = live["stream_start"]
            src.duration = round(live["position"], 1)
            src.live_window_start = round(live["window_start"], 1)
            src.live_window_keep = round(live["keep"], 1)
            # How far back YouTube lets *this* server go: about an hour from a home connection, but as
            # little as ~30 s from a datacenter. Say what it really is.
            back = max(0.0, live["position"] - live["window_start"])
            span = (f"{back / 3600:.0f} hours" if back >= 2 * 3600 else f"{int(back // 60)} min" if back >= 120
                    else f"{int(back)} seconds")
            # No clock in the text: a 24/7 stream's own clock reads thousands of hours. The page shows times
            # of day for live streams instead.
            src.notice = ("This stream is still live. Everything from its start up to now can be clipped "
                          "(YouTube keeps the last 12 hours of a live stream)." if live["from_start"]
                          else f"This stream is still live. YouTube only lets us go back about {span} in it"
                          + (" (use Clip last to grab what just happened)" if back < 120 else "")
                          + ". Anything older can be clipped once the stream ends.")
        except Exception:  # noqa: BLE001 - no usable window: say so instead of failing the lookup
            src.seekable = False
            src.notice = ("YouTube doesn't allow seeking back in this live stream. Come back when the "
                          "stream has ended: the replay becomes a normal video.")
    if parsed.site == "youtube" and info.get("live_status") == "post_live":
        src.youtube_post_live = True
    if parsed.site == "kick" and src.is_live:
        src.notice = KICK_LIVE_NOTICE
        src.thumbnail = src.thumbnail or kick_live_thumb(info)
        src.live_since = _live_since(info)
    return src


def _live_since(info: dict) -> float | None:
    """When a live stream started (epoch seconds), if the site says."""
    t = info.get("release_timestamp") or info.get("timestamp")
    return float(t) if isinstance(t, (int, float)) and t > 0 else None


KICK_LIVE_NOTICE = ("This stream is still live. You're clipping its live replay, whose clock "
                    "usually runs a few seconds (~7 s) behind the live player: check the preview "
                    "frames and nudge the start if needed.")


def _probe_kick_channel(parsed: ParsedUrl, t: int) -> SourceInfo:
    listing = _run_json(["--flat-playlist", "--playlist-items", "1:5"],
                        f"https://kick.com/{parsed.channel}/videos", t)
    entries = listing.get("entries") or []
    live = next((e for e in entries if e.get("is_live")), None)
    if not live:
        if entries:
            raise SourceError("This channel isn't live. Open its Videos tab and paste the link of "
                              "the broadcast you want.")
        raise SourceError("This channel isn't live and has no saved broadcasts.")
    vod_url = f"https://kick.com/{parsed.channel}/videos/{live['id']}"
    vod_parsed = parse_url(vod_url)
    info = _run_json([], vod_parsed.url, t)
    src = _info_to_source(vod_parsed, info, vod_parsed.url, KICK_LIVE_NOTICE)
    src.is_live = True
    src.thumbnail = src.thumbnail or kick_live_thumb(info)
    src.live_since = _live_since(info) or _live_since(live)
    return src


def _probe_twitch_channel(parsed: ParsedUrl, t: int) -> SourceInfo:
    # Twitch keeps an in-progress archive (VOD) of a live stream when the streamer
    # has "store past broadcasts" turned on. That archive is seekable.
    try:
        live_info = _run_json([], parsed.url, t)
    except SourceError as exc:
        raise SourceError("This channel isn't live. Paste a Twitch video link "
                          "(twitch.tv/videos/<id>) instead.") from exc
    listing = _run_json(["--flat-playlist", "--playlist-items", "1"],
                        f"https://www.twitch.tv/{parsed.channel}/videos?filter=archives&sort=time", t)
    entries = listing.get("entries") or []
    if entries and entries[0].get("id"):
        vid = str(entries[0]["id"]).lstrip("v")
        vod = parse_url(f"https://www.twitch.tv/videos/{vid}")
        try:
            info = _run_json([], vod.url, t)
            if info.get("live_status") in ("is_live", "post_live") or info.get("is_live") \
                    or (live_info.get("timestamp") and info.get("timestamp")
                        and abs(info["timestamp"] - live_info["timestamp"]) < 600):
                src = _info_to_source(vod, info, vod.url,
                                      "This stream is still live; you're clipping its archive. "
                                      "Check the preview frames and nudge if needed.")
                src.is_live = True
                # An archive still being written has no thumbnail yet: the live preview is the same stream.
                src.thumbnail = src.thumbnail or _thumb(live_info)
                return src
        except SourceError:
            pass
    src = _info_to_source(parsed, live_info, parsed.url)
    src.is_live, src.seekable = True, False
    src.notice = ("This Twitch channel doesn't keep a replay of the live stream (past broadcasts "
                  "are off or hidden), so it can't be clipped until a VOD is available.")
    return src


def section_download_args(url: str, quality: str, start: float, end: float, out_path: str) -> list[str]:
    """yt-dlp command that downloads only [start, end] (already padded).

    MP4, not Matroska: the video is copied from the keyframe before `start`, and only MP4 records how much earlier
    that is (an edit list), so the file's 0 is `start`. Matroska moved 0 to the keyframe: 1080p YouTube clips came
    out up to several seconds early (2026-12-22).
    """
    return base_args() + format_args(quality) + [
        "--download-sections", f"*{start:.3f}-{end:.3f}",
        "--merge-output-format", "mp4",
        "--newline", "--no-part", "--no-mtime", "--no-progress",
        "--concurrent-fragments", "4",
        "-o", out_path,
        "--", url,
    ]
