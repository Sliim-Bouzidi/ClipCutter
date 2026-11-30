import pytest

from clipper.urls import UrlError, parse_url

UUID = "01a214cb-42f8-75cd-b00f-f083ea893dfd"


@pytest.mark.parametrize("raw,site,kind,url", [
    (f"https://kick.com/xqc/videos/{UUID}", "kick", "vod", f"https://kick.com/xqc/videos/{UUID}"),
    (f"kick.com/XQC/videos/{UUID}?t=1", "kick", "vod", f"https://kick.com/xqc/videos/{UUID}"),
    (f"https://www.kick.com/video/{UUID}", "kick", "vod", f"https://kick.com/video/{UUID}"),
    ("https://kick.com/tunesf", "kick", "channel", "https://kick.com/tunesf"),
    ("https://kick.com/tunesf/videos", "kick", "channel", "https://kick.com/tunesf"),
    ("https://kick.com/tunesf/clips/clip_01ABCDEFGHJKMNPQRS", "kick", "clip",
     "https://kick.com/tunesf/clips/clip_01ABCDEFGHJKMNPQRS"),
    ("https://www.twitch.tv/videos/2290000000", "twitch", "vod", "https://www.twitch.tv/videos/2290000000"),
    ("https://m.twitch.tv/somechannel", "twitch", "channel", "https://www.twitch.tv/somechannel"),
    ("https://clips.twitch.tv/FunnyClipSlug-abc", "twitch", "clip", "https://clips.twitch.tv/FunnyClipSlug-abc"),
    ("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s", "youtube", "vod",
     "https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    ("https://youtu.be/dQw4w9WgXcQ?si=xyz", "youtube", "vod", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    ("https://youtube.com/live/dQw4w9WgXcQ", "youtube", "vod", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    ("https://m.youtube.com/shorts/dQw4w9WgXcQ", "youtube", "vod", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    ("https://www.youtube.com/@LoLEsports/live", "youtube", "channel", "https://www.youtube.com/@LoLEsports/live"),
])
def test_accepts_and_canonicalises(raw, site, kind, url):
    p = parse_url(raw)
    assert (p.site, p.kind, p.url) == (site, kind, url)


@pytest.mark.parametrize("raw", [
    "",
    "   ",
    "ftp://kick.com/xqc",
    "file:///etc/passwd",
    "https://evil.com/kick.com/xqc",
    "https://kick.com.evil.com/xqc",
    "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
    "https://user:pass@kick.com/xqc",
    "https://kick.com:8443/xqc",
    "https://kick.com/browse",
    "https://kick.com/xqc/videos/not-a-uuid",
    "https://kick.com/xqc; rm -rf /",
    "https://kick.com/--exec=id",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/playlist?list=PL123",
    "https://www.twitch.tv/directory",
    "https://www.twitch.tv/videos/abc",
    "http://127.0.0.1/x",
    "https://kick.com/" + "a" * 600,
    "https://kick.com/xqc\nhttps://evil.com",
])
def test_rejects(raw):
    with pytest.raises(UrlError):
        parse_url(raw)


def test_never_starts_with_dash():
    # Canonical URLs are always absolute https URLs, so they can't be read as yt-dlp options.
    for raw in ["kick.com/xqc", "youtu.be/dQw4w9WgXcQ", "twitch.tv/videos/1"]:
        assert parse_url(raw).url.startswith("https://")


def test_probe_result_says_how_the_page_can_play_the_source():
    from clipper.ytdlp import _info_to_source

    yt = _info_to_source(parse_url("https://youtu.be/jNQXAC9IVRw"), {"id": "jNQXAC9IVRw", "title": "t"}, "u")
    assert (yt.player, yt.video_id) == ("youtube", "jNQXAC9IVRw")
    tw = _info_to_source(parse_url("https://www.twitch.tv/videos/123456"), {"id": "v123456", "title": "t"}, "u")
    assert (tw.player, tw.video_id) == ("twitch", "123456")
    formats = [{"protocol": "m3u8_native", "url": f"https://cdn/{h}.m3u8", "height": h} for h in (160, 360, 480, 720, 1080)]
    kick = _info_to_source(parse_url("https://kick.com/xqc/videos/01a22426-b818-7572-ad81-fc83183561e9"),
                           {"id": "x", "title": "t", "formats": formats}, "u")
    assert (kick.player, kick.stream_url) == ("hls", "https://cdn/720.m3u8")
    # Not the master playlist, even when there is one: web.kick.com refuses other sites (CORS), the CDN doesn't.
    master = [{**f, "manifest_url": "https://web.kick.com/master.m3u8"} for f in formats]
    kick = _info_to_source(parse_url("https://kick.com/xqc/videos/01a22426-b818-7572-ad81-fc83183561e9"),
                           {"id": "x", "title": "t", "formats": master}, "u")
    assert kick.stream_url == "https://cdn/720.m3u8"
    # A Twitch clip: a plain file the page's player plays (480p chosen when there is one).
    # Twitch's vertical crops ("portrait-…") are skipped; up to 1080p.
    files = [{"format_id": f"portrait-{h}", "protocol": "https", "url": f"https://clips/p{h}.mp4", "height": h}
             for h in (480, 720)]
    files += [{"format_id": str(h), "protocol": "https", "url": f"https://clips/{h}.mp4", "height": h}
              for h in (360, 480, 720, 1080)]
    clip = _info_to_source(parse_url("https://clips.twitch.tv/SomeClipSlug"),
                           {"id": "c", "title": "t", "formats": files}, "u")
    assert (clip.player, clip.stream_url) == ("file", "https://clips/1080.mp4")
    # A Kick clip: one HLS stream whose height isn't given.
    kclip = _info_to_source(parse_url("https://kick.com/xqc/clips/clip_01M84F46MH6BHK50AC66B76Q8X"),
                            {"id": "k", "title": "t", "formats": [{"protocol": "m3u8_native", "url": "https://k/p.m3u8"}]}, "u")
    assert (kclip.player, kclip.stream_url) == ("hls", "https://k/p.m3u8")
    # Video-only files are skipped (no sound), audio-only formats too.
    silent = [{"protocol": "https", "url": "https://v/1.mp4", "height": 480, "acodec": "none"},
              {"protocol": "https", "url": "https://a/1.m4a", "vcodec": "none"}]
    assert _info_to_source(parse_url("https://clips.twitch.tv/SomeClipSlug"),
                           {"id": "c", "title": "t", "formats": silent}, "u").player is None
    # Twitch replay HLS can't be played by the page (no CORS); without the embed's id there is no player.
    nothing = _info_to_source(parse_url("https://clips.twitch.tv/SomeClipSlug"),
                              {"id": "c", "title": "t", "formats": formats}, "u")
    assert nothing.player is None


def test_thumbnail_is_the_sharp_one():
    from clipper.tasks import _thumb_quality
    from clipper.ytdlp import _info_to_source, _thumb, kick_live_thumb

    # Twitch live: the listed 1280x720 preview over the full-size 0x0 one.
    live = {"thumbnail": "https://static-cdn.jtvnw.net/previews-ttv/live_user_x-0x0.jpg",
            "thumbnails": [{"url": "https://static-cdn.jtvnw.net/previews-ttv/live_user_x-1280x720.jpg"},
                           {"url": "https://static-cdn.jtvnw.net/previews-ttv/live_user_x-0x0.jpg"}]}
    assert _thumb(live).endswith("-1280x720.jpg")
    # Twitch replay: the full-size one, not the 90x60 listed first.
    vod = {"thumbnail": "https://cdn/thumb0-0x0.jpg",
           "thumbnails": [{"url": "https://cdn/thumb0-90x60.jpg"}, {"url": "https://cdn/thumb0-0x0.jpg"}]}
    assert _thumb(vod) == "https://cdn/thumb0-0x0.jpg"
    # Size templates are filled; "still processing" placeholders don't count.
    assert _thumb({"thumbnail": "https://cdn/t-%{width}x%{height}.jpg"}) == "https://cdn/t-1280x720.jpg"
    assert _thumb({"thumbnail": "https://vod-secure.twitch.tv/_404/404_processing_320x180.png"}) is None
    # Kick live: the channel's 720p preview, only with a real channel id.
    assert kick_live_thumb({"channel_id": "2587387"}) == \
        "https://web.kick.com/api/v1/channels/2587387/thumbnail.jpeg?height=720"
    assert kick_live_thumb({}) is None
    past = _info_to_source(parse_url("https://kick.com/xqc/videos/01a22426-b818-7572-ad81-fc83183561e9"),
                           {"id": "x", "title": "t", "channel_id": "1"}, "u")
    assert past.thumbnail is None  # a past broadcast gets a frame of its own instead
    # Frames grabbed from the stream itself: from 720p, not the smallest rendition.
    assert _thumb_quality(["1080p60", "720p60", "480p30", "360p30", "160p30"]) == "720p60"
    assert _thumb_quality(["480p30", "160p30"]) == "480p30"
    assert _thumb_quality([]) == "360p30"


def test_live_since_is_when_the_stream_went_live():
    from clipper.ytdlp import _live_since

    assert _live_since({"release_timestamp": 1700000000, "timestamp": 1699999990}) == 1700000000
    assert _live_since({"timestamp": 1699999990}) == 1699999990
    assert _live_since({}) is None
    assert _live_since({"timestamp": "soon"}) is None
