import shutil
import subprocess
import time

import pytest

from clipper import pipeline, ytdlp
from clipper.pipeline import Clip, group_clips, plan_section

HAVE_FFMPEG = shutil.which(pipeline.FFMPEG_BIN) and shutil.which(pipeline.FFPROBE_BIN)


def test_plan_section_pads_and_clamps():
    s = plan_section(100, 130, duration=1000, pad=8)
    assert (s.start, s.end, s.offset, s.length) == (92, 138, 8, 30)
    s = plan_section(3, 10, duration=None, pad=8)
    assert (s.start, s.offset) == (0, 3)
    s = plan_section(990, 999, duration=1000, pad=8)
    assert s.end == 1000


def test_group_clips():
    clips = [Clip("a", 0, 1, True), Clip("b", 2, 3), Clip("c", 4, 5), Clip("d", 6, 7, True)]
    groups = group_clips(clips)
    assert [[c.name for c in g] for g in groups] == [["a", "b"], ["c"], ["d"]]


def test_safe_filename():
    assert pipeline.safe_filename("Pentakill! <script>", "x") == "Pentakill script"
    assert pipeline.safe_filename("../../etc/passwd", "x") == "etcpasswd"
    assert pipeline.safe_filename("", "clip_1") == "clip_1"
    assert pipeline.safe_filename("خماسية", "x") == "خماسية"


def test_ytdlp_command_is_argument_list_with_safe_options():
    cmd = ytdlp.section_download_args("https://kick.com/x/videos/1", "1080p60", 92, 138, "/w/p.%(ext)s")
    assert cmd[cmd.index("--download-sections") + 1] == "*92.000-138.000"
    assert cmd[-2:] == ["--", "https://kick.com/x/videos/1"]
    # Matroska loses how far before the start the first keyframe is, so the cut would come out early.
    assert cmd[cmd.index("--merge-output-format") + 1] == "mp4"
    assert "--ignore-config" in cmd
    assert "--exec" not in cmd


@pytest.mark.parametrize("bad", ["99999p60", "50p30", "1080p999", "abc", "1080p60;rm", "--exec", "960p", "p60"])
def test_quality_allow_list(bad):
    with pytest.raises(ValueError):
        ytdlp.parse_quality(bad)


def test_quality_list_caps_and_dedupes():
    formats = [{"height": 1080, "fps": 60, "vcodec": "avc1"}, {"height": 1080, "fps": 59.94, "vcodec": "vp9"},
               {"height": 2160, "fps": 60, "vcodec": "vp9"}, {"height": 720, "fps": 30, "vcodec": "avc1"},
               {"height": None, "vcodec": "none"}]
    assert ytdlp.quality_list(formats) == ["1080p60", "720p30"]


@pytest.mark.parametrize("measured,snapped", [(59.87, 59.94), (60.0, 60.0), (59.94, 59.94), (29.98, 29.97),
                                              (25.1, 25.0), (0, 30.0), (90.0, 90.0)])
def test_snap_fps(measured, snapped):
    assert pipeline.snap_fps(measured) == snapped


def test_cfr_output_rate():
    args = pipeline.single_cut_args("p.mkv", 8, 30, "o.mp4", 60.0)
    assert args[args.index("-fps_mode") + 1] == "cfr" and args[args.index("-r") + 1] == "60"


def test_single_cut_args_match_proven_recipe():
    args = pipeline.single_cut_args("part.mp4", 8, 30, "out.mp4")
    joined = " ".join(args)
    assert "-ss 8.000 -i part.mp4 -t 30.000" in joined
    for flag in ["-c:v libx264", "-crf 16", "-preset faster", "-pix_fmt yuv420p", "-c:a aac",
                 "-b:a 192k", "-ar 48000", "-movflags +faststart"]:
        assert flag in joined


@pytest.fixture(scope="module")
def source_video(tmp_path_factory):
    if not HAVE_FFMPEG:
        pytest.skip("ffmpeg not installed")
    path = tmp_path_factory.mktemp("src") / "src.mkv"
    subprocess.run([pipeline.FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
                    "-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=60:duration=40",
                    "-f", "lavfi", "-i", "sine=frequency=440:duration=40:sample_rate=44100",
                    "-c:v", "libx264", "-preset", "ultrafast", "-g", "120", "-c:a", "libopus",
                    "-shortest", str(path)], check=True)
    return str(path)


@pytest.mark.skipif(not HAVE_FFMPEG, reason="ffmpeg not installed")
def test_single_cut_produces_exact_1080p60_mp4_with_aac(source_video, tmp_path):
    out = str(tmp_path / "out.mp4")
    seen = []
    pipeline.run(pipeline.single_cut_args(source_video, 8.0, 10.0, out), 120, seen.append)
    info = pipeline.media_summary(out)
    assert (info["width"], info["height"], info["fps"]) == (1920, 1080, 60)
    assert info["has_audio"] and info["audio_codec"] == "aac" and info["video_codec"] == "h264"
    assert abs(info["duration"] - 10.0) < 0.1
    assert seen and max(seen) > 5


@pytest.mark.skipif(not HAVE_FFMPEG, reason="ffmpeg not installed")
def test_concat_combines_plays(source_video, tmp_path):
    out = str(tmp_path / "combo.mp4")
    parts = [(source_video, 2.0, 4.0, True), (source_video, 20.0, 6.0, True)]
    pipeline.run(pipeline.concat_cut_args(parts, 1920, 1080, 60, out), 180)
    info = pipeline.media_summary(out)
    assert info["has_audio"] and info["audio_codec"] == "aac"
    assert abs(info["duration"] - 10.0) < 0.15


@pytest.mark.skipif(not HAVE_FFMPEG, reason="ffmpeg not installed")
def test_concat_fills_missing_audio(source_video, tmp_path):
    silent = str(tmp_path / "silent.mp4")
    subprocess.run([pipeline.FFMPEG_BIN, "-y", "-loglevel", "error", "-i", source_video, "-an", "-t", "5",
                    "-c:v", "copy", silent], check=True)
    out = str(tmp_path / "mixed.mp4")
    parts = [(silent, 0.0, 3.0, False), (source_video, 10.0, 3.0, True)]
    pipeline.run(pipeline.concat_cut_args(parts, 1920, 1080, 60, out), 180)
    assert pipeline.media_summary(out)["has_audio"]


def test_run_timeout_kills_process():
    cmd = ["python", "-c", "import time; time.sleep(30)"]
    t = time.monotonic()
    with pytest.raises(pipeline.PipelineError, match="Timed out"):
        pipeline.run(cmd, 1)
    assert time.monotonic() - t < 10


@pytest.mark.skipif(not shutil.which("sh") or not hasattr(__import__("os"), "killpg"),
                    reason="process groups are POSIX only")
def test_run_timeout_kills_what_the_command_started():
    # yt-dlp starts ffmpeg: killing yt-dlp alone left ffmpeg holding the output open, and the timeout never
    # returned (a Twitch archive still being written ran for 10 minutes past its 180 s on the server).
    cmd = ["sh", "-c", "sleep 30 & sleep 30"]
    t = time.monotonic()
    with pytest.raises(pipeline.PipelineError, match="Timed out"):
        pipeline.run(cmd, 1)
    assert time.monotonic() - t < 10


@pytest.mark.skipif(not HAVE_FFMPEG, reason="ffmpeg not installed")
def test_proxy_keeps_timeline(source_video, tmp_path):
    out = str(tmp_path / "proxy.mp4")
    pipeline.run(pipeline.proxy_args(source_video, out), 120)
    info = pipeline.media_summary(out)
    assert info["height"] == 720 and info["has_audio"]
    assert abs(info["duration"] - 40.0) < 0.2


def test_cookies_are_passed_as_a_writable_copy(tmp_path, monkeypatch):
    import dataclasses
    import os
    import stat
    src = tmp_path / "cookies.txt"
    src.write_text("# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSID\tx\n")
    os.chmod(src, stat.S_IREAD)  # mounted read-only on the server
    monkeypatch.setattr(ytdlp, "settings", dataclasses.replace(ytdlp.settings, ytdlp_cookies_file=str(src),
                                                               data_dir=str(tmp_path / "data")))
    args = ytdlp.base_args()
    used = args[args.index("--cookies") + 1]
    assert used != str(src) and os.access(used, os.W_OK)
    assert open(used).read() == src.read_text()


def test_no_cookies_flag_without_a_file(monkeypatch):
    import dataclasses
    monkeypatch.setattr(ytdlp, "settings", dataclasses.replace(ytdlp.settings, ytdlp_cookies_file="/nope/cookies.txt"))
    assert "--cookies" not in ytdlp.base_args()



@pytest.mark.parametrize("raw,clean", [
    ("🔴Live : Arsenal vs Manchester City", "Live : Arsenal vs Manchester City"),
    ("🔴 🔴 LIVE | TUNESF Finals", "LIVE | TUNESF Finals"),
    ("🐝LIVE🐝CLICK", "LIVE🐝CLICK"),
    ("Tunisian Esports Super League", "Tunisian Esports Super League"),
    ("[EN] Worlds 2026 Finals", "[EN] Worlds 2026 Finals"),
    ("🔴", "🔴"),
])
def test_clean_title(raw, clean):
    assert ytdlp.clean_title(raw) == clean


@pytest.mark.skipif(not HAVE_FFMPEG, reason="ffmpeg not installed")
def test_last_n_clip_survives_the_window_sliding(source_video, tmp_path, monkeypatch):
    # The live window moved on between choosing the clip and downloading it: the part starts 3 s late.
    monkeypatch.setattr(pipeline, "download_part", lambda *a, **k: (source_video, 13.0))
    out = str(tmp_path / "last.mp4")
    clip = Clip("Last 10 s", 10.0, 20.0, flexible_start=True)
    info = pipeline.cut_group("u", "1080p60", None, [clip], str(tmp_path), out, time.monotonic() + 120,
                              lambda f: None, "g0")
    assert abs(info["duration"] - 7.0) < 0.15
    # A clip with typed times still refuses instead of silently cutting something else.
    with pytest.raises(pipeline.PipelineError, match="older than"):
        pipeline.cut_group("u", "1080p60", None, [Clip("typed", 10.0, 20.0)], str(tmp_path), out,
                           time.monotonic() + 120, lambda f: None, "g1")



def test_run_stops_a_stalled_download():
    # Prints one progress line, then hangs: stopped after stall_after, not after the full timeout.
    cmd = ["python", "-c", "import time; print('time=00:00:01.00', flush=True); time.sleep(30)"]
    t = time.monotonic()
    with pytest.raises(pipeline.PipelineError, match="stopped making progress"):
        pipeline.run(cmd, 60, lambda s: None, stall_after=3)
    assert time.monotonic() - t < 15



@pytest.mark.parametrize("label,parsed", [("960p30", (960, 30)), ("428p30", (428, 30)), ("1080p60", (1080, 60)),
                                          ("2160p60", (1080, 60))])
def test_quality_accepts_real_video_heights(label, parsed):
    assert ytdlp.parse_quality(label) == parsed


def test_quality_list_uses_youtube_class_names_not_pixel_heights():
    # A 2:1 upload: YouTube's 1080p is 1920x960, its 480p is 854x428 (Tk3o6RjCOec).
    fmts = [{"width": w, "height": h, "fps": 30, "vcodec": "avc1", "format_note": n} for w, h, n in [
        (256, 128, "144p"), (426, 214, "240p"), (640, 320, "360p"), (854, 428, "480p"), (1280, 640, "720p"),
        (1920, 960, "1080p"), (2560, 1280, "1440p"), (3840, 1920, "2160p")]]
    fmts.append({"width": 1920, "height": 960, "fps": 30, "vcodec": "vp09", "format_note": None})  # HLS twin
    fmts.append({"width": None, "height": None, "vcodec": "none", "format_note": "medium"})  # audio
    assert ytdlp.quality_list(fmts) == ["1080p30", "720p30", "480p30", "360p30", "240p30", "144p30"]


@pytest.mark.parametrize("w,h,cls", [(1920, 960, 1080), (854, 428, 480), (256, 128, 144), (1080, 1920, 1080),
                                     (720, 1280, 720), (1440, 1080, 1080), (1920, 1080, 1080), (284, 160, 160),
                                     (1920, 800, 1080)])
def test_quality_class_without_format_note(w, h, cls):
    assert ytdlp.quality_class({"width": w, "height": h}) == cls


def test_format_args_pick_the_named_class_first():
    sel = ytdlp.format_args("1080p30")[1]
    assert sel.startswith("bv*[format_note^=1080p]+ba/")
    assert "[height<=1080]" in sel


def test_format_args_prefer_sharpest_sdr_codec():
    sort = ytdlp.format_args("1080p60")[3]
    assert sort.startswith("res:1080,fps:60,hdr:sdr") and "vcodec" not in sort  # yt-dlp's AV1 > VP9 > H.264
    assert "vcodec:h264" in ytdlp.format_args("1080p60", h264=True)[3]

def _cookie(name, value):
    return f".youtube.com\tTRUE\t/\tTRUE\t0\t{name}\t{value}\n"


HEADER = "# Netscape HTTP Cookie File\n"


def _yt_dlp_saves(path, text, when):
    """What yt-dlp does when it exits: rewrite its cookie file."""
    import os
    with open(path, "w") as f:
        f.write(text)
    os.utime(path, (when, when))


def test_cookies_keep_what_google_rotated_across_restarts(tmp_path, monkeypatch):
    import dataclasses
    src = tmp_path / "cookies.txt"
    src.write_text(HEADER + _cookie("SID", "a") + _cookie("PSIDTS", "old"))
    monkeypatch.setattr(ytdlp, "settings", dataclasses.replace(ytdlp.settings, ytdlp_cookies_file=str(src),
                                                               data_dir=str(tmp_path / "data")))
    first = ytdlp.cookies_copy()
    assert "PSIDTS\told" in open(first).read()
    _yt_dlp_saves(first, HEADER + _cookie("SID", "a") + _cookie("PSIDTS", "new"), time.time() + 5)
    # The next run (e.g. after a deploy rewrote the same exported file) starts from the rotated cookies.
    src.write_text(src.read_text())
    second = ytdlp.cookies_copy()
    assert "PSIDTS\tnew" in open(second).read()
    # A run that got logged out does not overwrite the jar.
    _yt_dlp_saves(second, HEADER + _cookie("PREF", "x"), time.time() + 10)
    assert "PSIDTS\tnew" in open(ytdlp.cookies_copy()).read()


def test_newly_exported_cookies_replace_the_jar(tmp_path, monkeypatch):
    import dataclasses
    src = tmp_path / "cookies.txt"
    src.write_text(HEADER + _cookie("SID", "old-account"))
    monkeypatch.setattr(ytdlp, "settings", dataclasses.replace(ytdlp.settings, ytdlp_cookies_file=str(src),
                                                               data_dir=str(tmp_path / "data")))
    running = ytdlp.cookies_copy()
    src.write_text(HEADER + _cookie("SID", "fresh"))
    assert "fresh" in open(ytdlp.cookies_copy()).read()
    # A run that started on the old cookies and finishes later must not bring them back.
    _yt_dlp_saves(running, HEADER + _cookie("SID", "old-account"), time.time() + 5)
    assert "fresh" in open(ytdlp.cookies_copy()).read()


@pytest.mark.skipif(not HAVE_FFMPEG, reason="ffmpeg not installed")
def test_poster_is_capped_at_requested_width_and_never_upscaled(source_video, tmp_path):
    big = tmp_path / "big.jpg"
    pipeline.run(pipeline.preview_args(source_video, 1.0, str(big), width=1280), 30)
    assert pipeline.media_summary(str(big))["width"] == 1280
    small = tmp_path / "small.jpg"
    pipeline.run(pipeline.preview_args(source_video, 1.0, str(small)), 30)
    assert pipeline.media_summary(str(small))["width"] == 640
    huge = tmp_path / "huge.jpg"  # wider than the source: kept at the source's 1920
    pipeline.run(pipeline.preview_args(source_video, 1.0, str(huge), width=4000), 30)
    assert pipeline.media_summary(str(huge))["width"] == 1920


def test_an_empty_download_is_an_error_not_a_clip(tmp_path):
    empty = tmp_path / "empty.mkv"
    empty.write_bytes(b"")
    with pytest.raises(pipeline.PipelineError, match="came back empty"):
        pipeline.require_video(str(empty))
    junk = tmp_path / "junk.mkv"
    junk.write_bytes(b"not a video")
    with pytest.raises(pipeline.PipelineError, match="came back empty"):
        pipeline.require_video(str(junk))


def test_require_video_passes_a_real_video(source_video):
    assert pipeline.require_video(source_video)["width"] == 1920


@pytest.mark.parametrize("site, is_live, url, own", [
    ("twitch", False, "https://www.twitch.tv/videos/1", True), ("twitch", True, "https://www.twitch.tv/videos/1", True),
    ("kick", True, "https://kick.com/x/videos/1", True), ("kick", False, "https://kick.com/x/videos/1", True),
    ("kick", False, "https://kick.com/x/clips/clip_1", False),
    ("youtube", False, "https://www.youtube.com/watch?v=1", False)])
def test_which_replays_download_piece_by_piece(tmp_path, monkeypatch, site, is_live, url, own):
    # Twitch replays, finished ones too, are fMP4 pieces: the server's ffmpeg (7.1) read them from the start
    # without reaching the asked time. Kick replays: ffmpeg started up to 10 s early when the asked time was
    # just before a piece's end. The app takes just the pieces itself. Others go through yt-dlp.
    calls = []
    monkeypatch.setattr(pipeline.youtube_live, "download_archive",
                        lambda url, q, s, e, out, deadline, on=None: calls.append("own") or 590.0)
    monkeypatch.setattr(pipeline, "download_section", lambda *a, **k: calls.append("yt-dlp") or "part.mkv")
    section = plan_section(600, 610, 7200)
    pipeline._download_part(url, "1080p60", section, str(tmp_path), "p", 60,
                            live={"site": site, "is_live": is_live})
    assert calls == ["own" if own else "yt-dlp"]


def test_a_kick_clip_downloads_from_its_beginning(tmp_path, monkeypatch):
    # Seeking in it, ffmpeg started up to 2.5 s early.
    asked = []
    monkeypatch.setattr(pipeline, "download_section", lambda url, q, sec, *a: asked.append(sec) or "part.mkv")
    _, start = pipeline._download_part("https://kick.com/x/clips/clip_1", "1080p60", plan_section(20, 25, 30),
                                       str(tmp_path), "p", 60, live={"site": "kick", "is_live": False})
    assert start == 0.0 and (asked[0].start, asked[0].end) == (0.0, 30)


@pytest.mark.parametrize("reason", [
    "The uploader has not made this video available in your country",
    "Video unavailable. The uploader has not made this video available in your country",
    "This video is not available from your location due to geo restriction",
])
def test_country_block_is_explained(reason):
    # Never yt-dlp's raw "your country": it means the server's country, which confused a visitor.
    message = ytdlp.friendly_error(f"ERROR: [youtube] EMGjiPvo89I: {reason}")
    assert "our server's country" in message and "your country" not in message


def test_missing_video_is_not_called_a_country_block():
    assert ytdlp.friendly_error("ERROR: [youtube] x: Video unavailable") == "Video not found. Check the link."
