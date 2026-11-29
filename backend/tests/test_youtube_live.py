import datetime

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
    out = tmp_path / "p.ts"
    start = youtube_live.download_archive("https://www.twitch.tv/videos/1", "1080p60", 22.0, 40.0, str(out),
                                          deadline=1e18)
    assert start == 20.0  # the segment holding 22 s starts at 20 s
    assert out.read_bytes() == b"init.mp42-muted.ts3.ts"
    with pytest.raises(youtube_live.LiveWindowError, match="isn't published yet"):
        youtube_live.download_archive("u", "1080p60", 60.0, 90.0, str(tmp_path / "q.ts"), deadline=1e18)
