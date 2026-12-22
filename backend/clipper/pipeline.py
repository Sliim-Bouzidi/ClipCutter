"""The proven cut technique: download only the needed seconds, then re-encode exactly.

1. ``yt-dlp --download-sections "*START-END"`` with PAD seconds on each side
   (never the whole stream).
2. ``ffmpeg -ss <offset> -i part -t <len>`` + libx264/AAC re-encode, so the cut is
   frame-accurate and editors like CapCut read the audio.
3. Plays marked "combine with next" are joined with the ffmpeg concat filter.
"""
from __future__ import annotations

import glob
import json
import os
import re
import subprocess
import threading
import time
from collections import deque
from dataclasses import dataclass
from typing import Callable, Iterable

from . import youtube_live, ytdlp
from .config import settings

FFMPEG_BIN = os.getenv("FFMPEG_BIN", "ffmpeg")
FFPROBE_BIN = os.getenv("FFPROBE_BIN", "ffprobe")

ProgressFn = Callable[[float], None]


class PipelineError(RuntimeError):
    pass


@dataclass(frozen=True)
class Clip:
    name: str
    start: float
    end: float
    combine_with_next: bool = False
    # "Last N seconds" clips: if the live window slid past the start meanwhile, start at the oldest
    # moment still available instead of failing (a slightly shorter clip beats an error).
    flexible_start: bool = False

    @property
    def length(self) -> float:
        return self.end - self.start


@dataclass(frozen=True)
class Section:
    """A padded download window around a clip and where the clip sits inside it."""
    start: float
    end: float
    offset: float
    length: float


def plan_section(start: float, end: float, duration: float | None, pad: float | None = None) -> Section:
    pad = settings.pad_seconds if pad is None else pad
    s = max(0.0, start - pad)
    e = end + pad
    if duration:
        e = min(e, duration)
    return Section(start=round(s, 3), end=round(e, 3), offset=round(start - s, 3), length=round(end - start, 3))


def group_clips(clips: Iterable[Clip]) -> list[list[Clip]]:
    """Split clips into output files; "combine with next" chains clips together."""
    groups: list[list[Clip]] = []
    current: list[Clip] = []
    for clip in clips:
        current.append(clip)
        if not clip.combine_with_next:
            groups.append(current)
            current = []
    if current:
        groups.append(current)
    return groups


_SAFE_NAME_RE = re.compile(r"[^\w\- .]+", re.UNICODE)


def safe_filename(name: str, fallback: str) -> str:
    cleaned = _SAFE_NAME_RE.sub("", name or "").strip(" .")
    cleaned = re.sub(r"\s+", " ", cleaned)[:60].strip(" .")
    return cleaned or fallback


def encode_args() -> list[str]:
    return ["-c:v", "libx264", "-crf", str(settings.x264_crf), "-preset", settings.x264_preset,
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
            "-movflags", "+faststart"]


_STD_RATES = (23.976, 24.0, 25.0, 29.97, 30.0, 48.0, 50.0, 59.94, 60.0)


def snap_fps(fps: float) -> float:
    """Snap a measured frame rate to the nearest standard one (sources often have jittery timestamps)."""
    if not fps or fps <= 0:
        return 30.0
    best = min(_STD_RATES, key=lambda r: abs(r - fps))
    return best if abs(best - fps) / best < 0.02 else round(fps, 3)


def _rate_arg(fps: float) -> str:
    return {23.976: "24000/1001", 29.97: "30000/1001", 59.94: "60000/1001"}.get(fps, f"{fps:g}")


def single_cut_args(part: str, offset: float, length: float, out: str, fps: float | None = None) -> list[str]:
    rate = ["-fps_mode", "cfr", "-r", _rate_arg(fps)] if fps else []
    return [FFMPEG_BIN, "-hide_banner", "-nostdin", "-y",
            "-ss", f"{offset:.3f}", "-i", part, "-t", f"{length:.3f}",
            "-map", "0:v:0", "-map", "0:a:0?", *rate,
            *encode_args(), "-progress", "pipe:1", "-nostats", out]


def concat_cut_args(parts: list[tuple[str, float, float, bool]], width: int, height: int, fps: float,
                    out: str) -> list[str]:
    """parts: (path, offset, length, has_audio). Silent audio is generated where missing."""
    args = [FFMPEG_BIN, "-hide_banner", "-nostdin", "-y"]
    for path, offset, length, _ in parts:
        args += ["-ss", f"{offset:.3f}", "-t", f"{length:.3f}", "-i", path]
    silent_index = {}
    for i, (_, _, length, has_audio) in enumerate(parts):
        if not has_audio:
            silent_index[i] = len(parts) + len(silent_index)
            args += ["-f", "lavfi", "-t", f"{length:.3f}", "-i", "anullsrc=r=48000:cl=stereo"]
    filters, labels = [], []
    for i in range(len(parts)):
        filters.append(
            f"[{i}:v:0]scale={width}:{height}:force_original_aspect_ratio=decrease,"
            f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={_rate_arg(fps)},"
            f"format=yuv420p,setpts=PTS-STARTPTS[v{i}]")
        a_src = f"{silent_index[i]}:a:0" if i in silent_index else f"{i}:a:0"
        filters.append(f"[{a_src}]aresample=48000,aformat=channel_layouts=stereo,"
                       f"asetpts=PTS-STARTPTS[a{i}]")
        labels.append(f"[v{i}][a{i}]")
    filters.append(f"{''.join(labels)}concat=n={len(parts)}:v=1:a=1[vout][aout]")
    args += ["-filter_complex", ";".join(filters), "-map", "[vout]", "-map", "[aout]",
             *encode_args(), "-progress", "pipe:1", "-nostats", out]
    return args


def proxy_args(part: str, out: str) -> list[str]:
    """Light, fast-to-load copy of a downloaded window for scrubbing (same timeline as the part)."""
    return [FFMPEG_BIN, "-hide_banner", "-nostdin", "-y", "-i", part,
            "-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale=-2:720",
            "-c:v", "libx264", "-preset", "superfast", "-crf", "23", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out]


def preview_args(part: str, offset: float, out: str, width: int = 640) -> list[str]:
    return [FFMPEG_BIN, "-hide_banner", "-nostdin", "-y", "-ss", f"{offset:.3f}", "-i", part,
            "-frames:v", "1", "-vf", f"scale='min({width},iw)':-2", "-q:v", "4", out]


_TIME_RE = re.compile(r"time=(\d+):(\d+):(\d+(?:\.\d+)?)")
_OUT_TIME_RE = re.compile(r"out_time_us=(\d+)")


STALL_SECONDS = 120


def run(cmd: list[str], timeout: float, on_seconds: Callable[[float], None] | None = None,
        stall_after: float | None = STALL_SECONDS) -> str:
    """Run a command (argument list, never a shell) with a hard timeout.

    Calls ``on_seconds`` with the media time reached, parsed from ffmpeg output. When it is given, a
    command whose media time stops advancing for ``stall_after`` seconds is stopped too (a live replay
    asked for seconds it hasn't published waits for them otherwise). Returns the output's tail.
    """
    # Its own process group: yt-dlp starts ffmpeg, and killing yt-dlp alone left that ffmpeg running and
    # holding the output pipe open, so the read below never ended and the timeout stopped nothing.
    group = os.name == "posix"
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                            start_new_session=group)
    killed = threading.Event()

    def _kill_all() -> None:
        if group:
            try:
                os.killpg(proc.pid, 9)  # the command and everything it started
                return
            except OSError:
                pass
        proc.kill()

    def _kill() -> None:
        killed.set()
        _kill_all()

    timer = threading.Timer(timeout, _kill)
    timer.start()
    stalled = threading.Event()
    progress_state = {"best": -1.0, "at": time.monotonic()}

    def _report(t: float) -> None:
        if t > progress_state["best"] + 0.01:
            progress_state["best"], progress_state["at"] = t, time.monotonic()
        on_seconds(t)  # type: ignore[misc]

    def _watch() -> None:
        while proc.poll() is None and not killed.is_set():
            if time.monotonic() - progress_state["at"] > stall_after:  # type: ignore[operator]
                stalled.set()
                _kill()
                return
            time.sleep(1)

    if on_seconds and stall_after:
        threading.Thread(target=_watch, daemon=True).start()
    tail: deque[str] = deque(maxlen=40)
    buf = b""
    try:
        assert proc.stdout is not None
        while True:
            chunk = proc.stdout.read1(4096) if hasattr(proc.stdout, "read1") else proc.stdout.read(4096)
            if not chunk:
                break
            buf += chunk
            *lines, buf = re.split(rb"[\r\n]", buf)
            for raw in lines:
                line = raw.decode("utf-8", "replace").strip()
                if not line:
                    continue
                tail.append(line)
                if on_seconds:
                    m = _OUT_TIME_RE.search(line)
                    if m:
                        _report(int(m.group(1)) / 1_000_000)
                        continue
                    m = _TIME_RE.search(line)
                    if m:
                        h, mi, s = m.groups()
                        _report(int(h) * 3600 + int(mi) * 60 + float(s))
        proc.wait()
    finally:
        timer.cancel()
        if proc.poll() is None:  # interrupted (e.g. job timeout): never leave orphans
            _kill_all()
            proc.wait()
    output = "\n".join(tail)
    if stalled.is_set():
        raise PipelineError("The download stopped making progress (a live stream may not have published "
                            "those seconds yet). Try again in a minute.")
    if killed.is_set():
        raise PipelineError("Timed out.")
    if proc.returncode != 0:
        raise PipelineError(output)
    return output


def ffprobe_streams(path: str) -> dict:
    proc = subprocess.run([FFPROBE_BIN, "-v", "error", "-show_streams", "-show_format", "-of", "json", path],
                          capture_output=True, text=True, timeout=60, check=False)
    if proc.returncode != 0:
        raise PipelineError(f"ffprobe failed: {proc.stderr[-300:]}")
    return json.loads(proc.stdout)


def media_summary(path: str) -> dict:
    data = ffprobe_streams(path)
    v = next((s for s in data.get("streams", []) if s.get("codec_type") == "video"), None)
    a = next((s for s in data.get("streams", []) if s.get("codec_type") == "audio"), None)
    fps = 30.0
    for key in ("avg_frame_rate", "r_frame_rate"):
        rate = (v or {}).get(key) or "0/0"
        num, _, den = rate.partition("/")
        if float(num or 0) > 0 and float(den or 1) > 0 and float(num) / float(den or 1) <= 240:
            fps = float(num) / float(den or 1)
            break
    fps = snap_fps(fps)
    return {
        "width": int(v["width"]) if v else 0,
        "height": int(v["height"]) if v else 0,
        "fps": fps,
        "has_audio": a is not None,
        "audio_codec": a.get("codec_name") if a else None,
        "video_codec": v.get("codec_name") if v else None,
        "duration": float(data.get("format", {}).get("duration") or 0),
    }


def download_section(url: str, quality: str, section: Section, work: str, stem: str,
                     timeout: float, on_seconds: Callable[[float], None] | None = None) -> str:
    template = os.path.join(work, f"{stem}.%(ext)s")
    cmd = ytdlp.section_download_args(url, quality, section.start, section.end, template)
    try:
        run(cmd, timeout, on_seconds)
    except PipelineError as exc:
        raise PipelineError(ytdlp.friendly_error(str(exc))) from exc
    files = [f for f in glob.glob(os.path.join(work, f"{stem}.*")) if not f.endswith((".part", ".ytdl"))]
    if not files:
        raise PipelineError("Download produced no file.")
    return max(files, key=os.path.getsize)


def require_video(path: str) -> dict:
    """media_summary(path), or a PipelineError if the file has no video in it (a failed download)."""
    try:
        info = media_summary(path) if os.path.getsize(path) else None
    except (OSError, PipelineError, ValueError):
        info = None
    if not info or not info["width"] or info["duration"] <= 0:
        raise PipelineError("The download came back empty. Try again in a moment.")
    return info


def download_part(url: str, quality: str, section: Section, work: str, stem: str, timeout: float,
                  on_seconds: Callable[[float], None] | None = None, live: dict | None = None) -> tuple[str, float]:
    """Download a section and check it holds video; returns (file, where it starts in the source's clock)."""
    part, start = _download_part(url, quality, section, work, stem, timeout, on_seconds, live)
    require_video(part)
    return part, start


def _download_part(url: str, quality: str, section: Section, work: str, stem: str, timeout: float,
                   on_seconds: Callable[[float], None] | None = None, live: dict | None = None) -> tuple[str, float]:
    """Normally the file starts at section.start. A YouTube stream that is still live comes from its HLS
    window in whole 5-second segments, and one that just ended in whole 2-second pieces, so its file starts
    at the boundary at or before it.
    """
    if live and live.get("youtube_live") and live.get("stream_start"):
        out = os.path.join(work, f"{stem}.mkv")
        try:
            start = youtube_live.download(url, quality, float(live["stream_start"]), section.start, section.end,
                                          out, time.monotonic() + timeout, on_seconds)
        except youtube_live.LiveWindowError as exc:
            raise PipelineError(str(exc)) from exc
        except OSError as exc:
            raise PipelineError("Couldn't download the live stream from YouTube. Try again in a moment.") from exc
        return out, start
    kick = bool(live) and live.get("site") == "kick"
    kick_replay = kick and "/clips/" not in url
    if live and (live.get("site") == "twitch" or kick_replay):
        # The replay of a stream that is still live: its playlist is open and ffmpeg can't seek in it.
        # Every Twitch replay, finished ones too: they are fMP4 pieces now, and the server's ffmpeg (7.1) reads
        # those from the very start without ever reaching the asked time, so the download never ended
        # (2026-12-03). Taking just the pieces that cover the clip works whatever the ffmpeg.
        # Every Kick replay too: asked for a time just before a piece's end, ffmpeg gave the file from that
        # piece's beginning, so the clip came out up to 10 s early (2026-12-22). The pieces' starts are exact.
        out = os.path.join(work, f"{stem}.mkv")
        try:
            start = youtube_live.download_archive(url, quality, section.start, section.end, out,
                                                  time.monotonic() + timeout, on_seconds)
        except youtube_live.LiveWindowError as exc:
            raise PipelineError(str(exc)) from exc
        except OSError as exc:
            raise PipelineError("Couldn't download the stream's replay. Try again in a moment.") from exc
        return out, start
    if live and live.get("youtube_post_live"):
        out = os.path.join(work, f"{stem}.mkv")
        try:
            start = youtube_live.download_post_live(url, quality, section.start, section.end, out,
                                                    time.monotonic() + timeout, on_seconds)
        except youtube_live.LiveWindowError as exc:
            raise PipelineError(str(exc)) from exc
        except OSError as exc:
            raise PipelineError("Couldn't download the video from YouTube. Try again in a moment.") from exc
        if start is not None:
            return out, start
        # YouTube has finished the replay since the lookup: it's a normal video now.
    if kick:
        # A Kick clip has the replays' early-start problem, but its playlist is byte ranges of shared files, not
        # whole pieces. It's short: download it from its beginning, so ffmpeg has nothing to seek.
        section = Section(start=0.0, end=section.end, offset=section.start + section.offset, length=section.length)
    return download_section(url, quality, section, work, stem, timeout, on_seconds), section.start


def cut_group(url: str, quality: str, duration: float | None, group: list[Clip], work: str,
              out_path: str, deadline: float, progress: ProgressFn, stem: str, live: dict | None = None) -> dict:
    """Download each clip's padded section, then encode them into one MP4."""
    total = sum(c.length for c in group)
    sections = [plan_section(c.start, c.end, duration) for c in group]
    dl_total = sum(s.end - s.start for s in sections) or 1.0
    done_dl = 0.0
    parts: list[tuple[str, float, float, bool]] = []
    summaries = []

    def remaining() -> float:
        left = deadline - time.monotonic()
        if left <= 5:
            raise PipelineError("Timed out.")
        return left

    for i, sec in enumerate(sections):
        span = sec.end - sec.start

        def on_dl(t: float, base=done_dl, span=span) -> None:
            progress(0.5 * min(1.0, (base + min(t, span)) / dl_total))

        part, part_start = download_part(url, quality, sec, work, f"{stem}_p{i}", remaining(), on_dl, live)
        offset = round(group[i].start - part_start, 3)
        length = sec.length
        if offset < 0 and group[i].flexible_start and length + offset >= 1:
            length, offset = round(length + offset, 3), 0.0
        elif offset < 0:
            raise PipelineError("The start is older than what this live stream still keeps. "
                                "It can be clipped once the stream ends.")
        done_dl += span
        info = require_video(part)
        summaries.append(info)
        parts.append((part, offset, length, info["has_audio"]))
    progress(0.5)

    def on_enc(t: float) -> None:
        progress(0.5 + 0.5 * min(1.0, t / (total or 1.0)))

    if len(parts) == 1:
        part, offset, length, _ = parts[0]
        run(single_cut_args(part, offset, length, out_path, summaries[0]["fps"]), remaining(), on_enc)
    else:
        first = summaries[0]
        run(concat_cut_args(parts, first["width"] or 1920, first["height"] or 1080,
                            first["fps"] or 60, out_path), remaining(), on_enc)
    progress(1.0)
    return require_video(out_path)
