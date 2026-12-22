import datetime
import os
import re
import urllib.error

import pytest

from clipper import youtube_live
from clipper.youtube_live import parse_playlist, pick

# YouTube-style live media playlist: 5 s segments, a timestamp on some segments only.
PLAYLIST = """#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:5
#EXT-X-MEDIA-SEQUENCE:100
#EXTINF:5.0,
seg/100.ts
#EXT-X-PROGRAM-DATE-TIME:2026-11-29T15:00:05.000+00:00
#EXTINF:5.0,
seg/101.ts
#EXTINF:5.0,
seg/102.ts
#EXTINF:5.0,
seg/103.ts
"""
T0 = datetime.datetime(2026, 11, 29, 15, 0, tzinfo=datetime.timezone.utc).timestamp()


def test_timestamps_fill_both_ways():
    segs = parse_playlist(PLAYLIST, "https://manifest.example/hls/index.m3u8")
    assert [s.start - T0 for s in segs] == [0.0, 5.0, 10.0, 15.0]
    assert segs[0].uri == "https://manifest.example/hls/seg/100.ts"
    assert segs[-1].end - T0 == 20.0


def test_no_timestamps_is_refused():
    with pytest.raises(youtube_live.LiveWindowError):
        parse_playlist(PLAYLIST.replace("#EXT-X-PROGRAM-DATE-TIME:2026-11-29T15:00:05.000+00:00\n", ""), "https://x/")


def test_pick_covers_range_and_clamps_to_window():
    segs = parse_playlist(PLAYLIST, "https://x/")
    chosen = pick(segs, T0 + 6, T0 + 12)
    assert [s.uri.rsplit("/", 1)[-1] for s in chosen] == ["101.ts", "102.ts"]
    # Padding that runs past either end of the window is clamped, not an error.
    assert len(pick(segs, T0 - 30, T0 + 999)) == 4
    # Entirely older than the window: nothing.
    assert pick(segs, T0 - 60, T0 - 30) == []


def test_download_joins_segments_and_reports_real_start(tmp_path, monkeypatch):
    monkeypatch.setattr(youtube_live, "_repackage", lambda raw, out, deadline: os.replace(raw, out))
    segs = parse_playlist(PLAYLIST, "https://x/")
    monkeypatch.setattr(youtube_live, "playlist_urls", lambda url, q: ["https://x/index.m3u8"])
    monkeypatch.setattr(youtube_live, "window", lambda url: segs)
    monkeypatch.setattr(youtube_live, "fetch", lambda uri, timeout=30: uri.rsplit("/", 1)[-1].encode())
    out = tmp_path / "part.ts"
    stream_start = T0 - 3600  # stream began an hour before the first segment
    start = youtube_live.download("https://www.youtube.com/watch?v=x", "1080p60", stream_start,
                                  3600 + 7, 3600 + 12, str(out), deadline=1e18)
    assert start == 3605.0  # segment boundary at or before 3607
    assert out.read_bytes() == b"101.ts102.ts"


def test_download_older_than_window_explains(tmp_path, monkeypatch):
    segs = parse_playlist(PLAYLIST, "https://x/")
    monkeypatch.setattr(youtube_live, "playlist_urls", lambda url, q: ["https://x/index.m3u8"])
    monkeypatch.setattr(youtube_live, "window", lambda url: segs)
    with pytest.raises(youtube_live.LiveWindowError, match="live window"):
        youtube_live.download("u", "1080p60", T0 - 3600, 10, 20, str(tmp_path / "p.ts"), deadline=1e18)


def test_resolve_last_from_the_live_edge(monkeypatch):
    from clipper import store, tasks, ytdlp
    monkeypatch.setattr(store, "now", lambda: 1000)
    monkeypatch.setattr(ytdlp, "published_length", lambda url, q: None)  # no playlist: fall back to the estimate
    clips = [{"name": "Last 30 s", "last": 30, "start": None, "end": None}, {"name": "x", "start": 5, "end": 9}]
    # Kick/Twitch live: looked up at 600 s, 100 s ago -> edge 700 s, minus the replay margin.
    kick = {"is_live": True, "duration": 600, "probed_at": 900, "url": "u"}
    out = tasks.resolve_last(clips, kick, "1080p60")
    assert (out[0]["start"], out[0]["end"]) == (660.0, 690.0) and out[1] == clips[1]
    # A finished video: the last 30 s of it.
    assert tasks.resolve_last(clips, {"duration": 100}, "1080p60")[0]["start"] == 70.0
    # YouTube live: the playlist's own edge, never older than its window.
    monkeypatch.setattr(youtube_live, "bounds", lambda url, q, s: (3590.0, 3610.0))
    yt = {"youtube_live": True, "stream_start": 1, "url": "u", "is_live": True}
    out = tasks.resolve_last(clips, yt, "1080p60")
    assert (out[0]["start"], out[0]["end"]) == (3590.0, 3609.5)



def test_live_kick_twitch_end_at_what_is_published(monkeypatch):
    from clipper import store, tasks, ytdlp
    monkeypatch.setattr(store, "now", lambda: 1000)
    # The estimate says ~700 s, but the replay playlist only holds 650 s so far.
    monkeypatch.setattr(ytdlp, "published_length", lambda url, q: 650.0)
    src = {"is_live": True, "duration": 600, "probed_at": 900, "url": "u"}
    assert tasks.available_length(src, "1080p60") == 648.0
    out = tasks.resolve_last([{"name": "Last 30 s", "last": 30, "start": None, "end": None}], src, "1080p60")
    assert (out[0]["start"], out[0]["end"]) == (618.0, 648.0)


ARCHIVE = """#EXTM3U
#EXT-X-TARGETDURATION:10
#EXT-X-MAP:URI="init.mp4"
#EXTINF:10.0,
0.ts
#EXTINF:10.0,
1.ts
#EXTINF:4.5,
2-muted.ts
#EXTINF:10.0,
3.ts
"""


def test_archive_offsets_and_init_segment():
    segs, init = youtube_live.parse_offsets(ARCHIVE, "https://cdn.example/vod/chunked/index-dvr.m3u8")
    assert [s.start for s in segs] == [0.0, 10.0, 20.0, 24.5]
    assert init == "https://cdn.example/vod/chunked/init.mp4"


def test_download_archive_near_the_live_end(tmp_path, monkeypatch):
    monkeypatch.setattr(youtube_live, "playlist_urls", lambda url, q: ["https://x/index-dvr.m3u8"])
    blobs = {"https://x/index-dvr.m3u8": ARCHIVE.encode()}
    monkeypatch.setattr(youtube_live, "fetch", lambda u, timeout=30: blobs.get(u, u.rsplit("/", 1)[-1].encode()))
    monkeypatch.setattr(youtube_live, "_repackage", lambda raw, out, deadline: os.replace(raw, out))
    out = tmp_path / "p.mkv"
    start = youtube_live.download_archive("https://www.twitch.tv/videos/1", "1080p60", 22.0, 40.0, str(out),
                                          deadline=1e18)
    assert start == 20.0  # the segment holding 22 s starts at 20 s
    assert out.read_bytes() == b"init.mp42-muted.ts3.ts"
    with pytest.raises(youtube_live.LiveWindowError, match="isn't published yet"):
        youtube_live.download_archive("u", "1080p60", 60.0, 90.0, str(tmp_path / "q.ts"), deadline=1e18)


# The same playlist with YouTube-style URLs: the sequence number is a path part (/sq/<n>/), and large.
SQ_PLAYLIST = re.sub(r"seg/(\d+)\.ts", lambda m: f"videoplayback/sq/{100000 + int(m.group(1))}/file.ts", PLAYLIST)


def sq_of(uri: str) -> int:
    return int(uri.split("/sq/")[1].split("/")[0])


def test_extend_back_builds_older_segments_by_sequence_number():
    segs = parse_playlist(SQ_PLAYLIST, "https://x/")
    older = youtube_live.extend_back(segs, T0 - 12)
    # 12 s before the first listed segment, 5 s each: 3 more segments, 5 s apart.
    assert [sq_of(s.uri) for s in older[:4]] == [100097, 100098, 100099, 100100]
    assert [s.start - T0 for s in older[:4]] == [-15.0, -10.0, -5.0, 0.0]
    # Already covered, or URLs without numbers: unchanged.
    assert youtube_live.extend_back(segs, T0 + 1) is segs
    plain = parse_playlist(PLAYLIST, "https://x/")
    assert youtube_live.extend_back(plain, T0 - 60) is plain


@pytest.mark.parametrize("tag", ["/govp/lmt%3D381",  # from a home connection
                                 "/goap/lmt%3D381/govp/lmt%3D381"])  # from the server
def test_extend_back_leaves_out_the_encoder_session_tag(monkeypatch, tag):
    # Real YouTube URLs carry lmt (the encoder session). Older segments from before a reconnect are served only
    # without it: with the listed lmt they answer 404, and a 24/7 stream looked rewindable for 11 min, not 12 h.
    # The path is name/value pairs, so the whole pair goes: with only its value gone, the server got 400s.
    tagged = SQ_PLAYLIST.replace("/file.ts", f"{tag}/dur/5.000/file.ts")
    segs = parse_playlist(tagged, "https://x/")
    older = youtube_live.extend_back(segs, T0 - 12)
    assert [s.uri for s in older[:3]] == [f"https://x/videoplayback/sq/{n}/dur/5.000/file.ts"
                                          for n in (100097, 100098, 100099)]
    assert older[3:] == segs  # the listed ones keep their URLs

    def fetch(uri, timeout=30):
        pairs = uri.split("/videoplayback/")[1].split("/")[:-1]  # name/value pairs before the file name
        if len(pairs) % 2:
            raise urllib.error.HTTPError(uri, 400, "Bad Request", None, None)
        if "lmt%3D381" in uri and sq_of(uri) < 100100:  # any lmt but the old session's own: 404
            raise urllib.error.HTTPError(uri, 404, "Not Found", None, None)
        return b"x"

    monkeypatch.setattr(youtube_live, "fetch", fetch)
    now = T0 + 20
    assert now - youtube_live.reach(segs, T0 - 100 * 3600, now) >= youtube_live.REACH_TRIES[0] - 5


def test_reach_tries_again_after_a_passing_503(monkeypatch):
    # YouTube sometimes answers a kept segment with 503: that is not "gone", or 12 h shrinks to minutes.
    segs = parse_playlist(SQ_PLAYLIST, "https://x/")
    seen = set()

    def fetch(uri, timeout=30):
        if uri not in seen:
            seen.add(uri)
            raise urllib.error.HTTPError(uri, 503, "Service Unavailable", None, None)
        return b"x"

    monkeypatch.setattr(youtube_live, "fetch", fetch)
    now = T0 + 20
    assert now - youtube_live.reach(segs, T0 - 100 * 3600, now) >= youtube_live.REACH_TRIES[0] - 5


def test_download_older_than_the_playlist_fetches_by_sequence_number(tmp_path, monkeypatch):
    monkeypatch.setattr(youtube_live, "_repackage", lambda raw, out, deadline: os.replace(raw, out))
    segs = parse_playlist(SQ_PLAYLIST, "https://x/")
    monkeypatch.setattr(youtube_live, "playlist_urls", lambda url, q: ["https://x/index.m3u8"])
    monkeypatch.setattr(youtube_live, "window", lambda url: segs)
    monkeypatch.setattr(youtube_live.time, "time", lambda: T0 + 20)
    fetched = []
    monkeypatch.setattr(youtube_live, "fetch", lambda uri, timeout=30: fetched.append(uri) or b"x")
    stream_start = T0 - 3600
    start = youtube_live.download("u", "1080p60", stream_start, 3600 - 12, 3600 - 3, str(tmp_path / "p.ts"),
                                  deadline=1e18)
    assert start == 3600 - 15.0
    assert [sq_of(u) for u in fetched] == [100097, 100098, 100099]


def test_download_of_a_part_youtube_dropped_explains(tmp_path, monkeypatch):
    segs = parse_playlist(SQ_PLAYLIST, "https://x/")
    monkeypatch.setattr(youtube_live, "playlist_urls", lambda url, q: ["https://x/index.m3u8"])
    monkeypatch.setattr(youtube_live, "window", lambda url: segs)
    monkeypatch.setattr(youtube_live.time, "time", lambda: T0 + 20)

    def gone(uri, timeout=30):
        raise urllib.error.HTTPError(uri, 404, "Not Found", None, None)

    monkeypatch.setattr(youtube_live, "fetch", gone)
    with pytest.raises(youtube_live.LiveWindowError, match="no longer has that part"):
        youtube_live.download("u", "1080p60", T0 - 3600, 3600 - 12, 3600 - 3, str(tmp_path / "p.ts"), deadline=1e18)


def test_reach_finds_how_far_back_youtube_still_serves(monkeypatch):
    segs = parse_playlist(SQ_PLAYLIST, "https://x/")
    now = T0 + 20
    long_ago = T0 - 100 * 3600  # a 24/7 stream

    def kept_back_to(oldest):
        def fetch(uri, timeout=30):
            if T0 + (sq_of(uri) - 100100) * 5 < oldest:
                raise urllib.error.HTTPError(uri, 404, "Not Found", None, None)
            return b"x"
        return fetch

    # Kept ~12 h: the first try works.
    monkeypatch.setattr(youtube_live, "fetch", kept_back_to(now - 12 * 3600))
    assert now - youtube_live.reach(segs, long_ago, now) >= youtube_live.REACH_TRIES[0] - 5
    # Kept 4 h 1 min: the 12 h try fails, the 4 h one works, and the minute beyond it is found too.
    monkeypatch.setattr(youtube_live, "fetch", kept_back_to(now - 4 * 3600 - 60))
    assert abs(now - youtube_live.reach(segs, long_ago, now) - (4 * 3600 + 60)) <= 5
    # Kept 92 min: between the 4 h and 1 h marks, found exactly, not rounded down to 1 h.
    monkeypatch.setattr(youtube_live, "fetch", kept_back_to(now - 92 * 60))
    assert abs(now - youtube_live.reach(segs, long_ago, now) - 92 * 60) <= 5
    # The playlist itself lists over an hour (as from a home connection), but more is kept: found too.
    later = T0 + 65 * 60
    monkeypatch.setattr(youtube_live, "fetch", kept_back_to(T0 - 30 * 60))
    assert abs(later - youtube_live.reach(segs, long_ago, later) - 95 * 60) <= 5
    # Kept 14 min: found by bisecting, not 30 s.
    monkeypatch.setattr(youtube_live, "fetch", kept_back_to(now - 14 * 60))
    assert abs(now - youtube_live.reach(segs, long_ago, now) - 14 * 60) <= 5
    # Rewinding off (nothing older served): what the playlist lists.
    monkeypatch.setattr(youtube_live, "fetch", kept_back_to(T0))
    assert youtube_live.reach(segs, long_ago, now) == segs[0].start
    # A stream younger than 12 h: back to its start, not before.
    monkeypatch.setattr(youtube_live, "fetch", kept_back_to(now - 12 * 3600))
    young = T0 - 2 * 3600
    assert abs(youtube_live.reach(segs, young, now) - young) <= 5


# A YouTube stream that just ended ("post_live"): yt-dlp lists its formats as numbered 2-second pieces.
def post_live_format(itag: str, count: int = 10, first_sq: int = 0) -> dict:
    return {"format_id": itag, "target_duration": 2,
            "fragments": [{"url": f"https://rr1.example/videoplayback?itag={itag}&live=1&sq={first_sq + i}"}
                          for i in range(count)]}


def test_post_live_pieces_are_timed_by_sequence_number():
    segs = youtube_live.pieces(post_live_format("137", count=3, first_sq=5))
    assert [(s.start, s.end) for s in segs] == [(10.0, 12.0), (12.0, 14.0), (14.0, 16.0)]
    # No target duration: the video's length is shared evenly.
    fmt = post_live_format("137", count=4)
    del fmt["target_duration"]
    assert [s.start for s in youtube_live.pieces(fmt, total=10.0)] == [0.0, 2.5, 5.0, 7.5]


def test_download_post_live_fetches_only_the_pieces_it_needs(tmp_path, monkeypatch):
    formats = [post_live_format("137"), post_live_format("140")]
    monkeypatch.setattr(youtube_live, "post_live_formats", lambda url, q: (formats, 20.0))
    fetched = []
    monkeypatch.setattr(youtube_live, "fetch", lambda u, timeout=30: fetched.append(u) or u[-4:].encode())
    joined = []
    monkeypatch.setattr(youtube_live, "_join", lambda v, a, shift, out, deadline: joined.append(
        (open(v, "rb").read(), open(a, "rb").read(), shift)))
    start = youtube_live.download_post_live("https://www.youtube.com/watch?v=x", "1080p", 5.0, 9.0,
                                            str(tmp_path / "p.mkv"), deadline=1e18)
    assert start == 4.0  # the piece holding 5 s starts at 4 s
    assert joined == [(b"sq=2sq=3sq=4", b"sq=2sq=3sq=4", 0.0)]
    assert len(fetched) == 6  # 3 video + 3 audio pieces, not the whole stream


def test_download_post_live_steps_aside_once_youtube_built_the_replay(tmp_path, monkeypatch):
    monkeypatch.setattr(youtube_live, "post_live_formats", lambda url, q: None)
    assert youtube_live.download_post_live("u", "1080p", 5.0, 9.0, str(tmp_path / "p.mkv"), deadline=1e18) is None


def _live_info(stream_start: float) -> dict:
    return {"formats": [{"protocol": "m3u8_native", "url": "https://x/index.m3u8", "height": 144}],
            "release_timestamp": stream_start}


@pytest.mark.parametrize("first_sq", [100, 1000])
def test_describe_a_stream_kept_from_its_start_does_not_slide(monkeypatch, first_sq):
    # Live 8 min (or 83 min) and every piece back to its start served: 0:00 stays reachable until the
    # stream outgrows the 12 h YouTube keeps.
    playlist = re.sub(r"seg/(\d+)\.ts", lambda m: f"videoplayback/sq/{first_sq - 100 + int(m.group(1))}/file.ts",
                      PLAYLIST)
    segs = parse_playlist(playlist, "https://x/")
    monkeypatch.setattr(youtube_live, "window", lambda url: segs)
    monkeypatch.setattr(youtube_live, "fetch", lambda uri, timeout=30: b"x")
    monkeypatch.setattr(youtube_live.time, "time", lambda: T0 + 20)
    live = youtube_live.describe(_live_info(T0 - first_sq * 5))
    assert live["from_start"] and live["window_start"] == 0
    assert live["keep"] == youtube_live.REACH_TRIES[0]


def test_describe_a_stream_kept_only_in_part_slides(monkeypatch):
    # Live 83 min, but only its last 10 min served: what is kept now is all that is kept.
    playlist = re.sub(r"seg/(\d+)\.ts", lambda m: f"videoplayback/sq/{900 + int(m.group(1))}/file.ts", PLAYLIST)
    segs = parse_playlist(playlist, "https://x/")
    monkeypatch.setattr(youtube_live, "window", lambda url: segs)

    def fetch(uri, timeout=30):
        if sq_of(uri) < 1000 - 120:  # 120 pieces = 10 min before the first listed one
            raise urllib.error.HTTPError(uri, 404, "Not Found", None, None)
        return b"x"

    monkeypatch.setattr(youtube_live, "fetch", fetch)
    monkeypatch.setattr(youtube_live.time, "time", lambda: T0 + 20)
    live = youtube_live.describe(_live_info(T0 - 5000))
    assert not live["from_start"]
    assert abs(live["keep"] - (600 + 20)) <= 5


def test_describe_a_24_7_stream_slides(monkeypatch):
    segs = parse_playlist(SQ_PLAYLIST, "https://x/")
    monkeypatch.setattr(youtube_live, "window", lambda url: segs)
    monkeypatch.setattr(youtube_live, "fetch", lambda uri, timeout=30: b"x")
    monkeypatch.setattr(youtube_live.time, "time", lambda: T0 + 20)
    live = youtube_live.describe(_live_info(T0 - 100 * 3600))
    assert not live["from_start"]
    assert abs(live["keep"] - youtube_live.REACH_TRIES[0]) <= 5
