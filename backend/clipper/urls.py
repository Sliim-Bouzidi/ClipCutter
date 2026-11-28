"""Strict allow-list URL validation.

Only Kick, Twitch and YouTube links are accepted. Every accepted URL is rebuilt
from the parts we parsed (never passed through as typed), so nothing the user
typed beyond a channel name or video id ever reaches yt-dlp.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import parse_qs, urlsplit

MAX_URL_LENGTH = 500


class UrlError(ValueError):
    """Raised with a user-facing message when a URL is not accepted."""


@dataclass(frozen=True)
class ParsedUrl:
    site: str  # "kick" | "twitch" | "youtube"
    kind: str  # "vod" | "channel" | "clip"
    url: str  # canonical URL handed to yt-dlp
    channel: str | None = None
    video_id: str | None = None


KICK_HOSTS = {"kick.com", "www.kick.com"}
TWITCH_HOSTS = {"twitch.tv", "www.twitch.tv", "m.twitch.tv", "clips.twitch.tv"}
YOUTUBE_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}

_CHANNEL_RE = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_-]{0,39}$")
_TWITCH_CHANNEL_RE = re.compile(r"^[A-Za-z0-9_]{2,25}$")
_UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
_KICK_CLIP_RE = re.compile(r"^clip_[A-Za-z0-9]{10,40}$")
_DIGITS_RE = re.compile(r"^\d{1,15}$")
_TWITCH_CLIP_RE = re.compile(r"^[A-Za-z0-9_-]{3,100}$")
_YT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_YT_HANDLE_RE = re.compile(r"^@[A-Za-z0-9._-]{3,30}$")
_YT_CHANNEL_ID_RE = re.compile(r"^UC[A-Za-z0-9_-]{22}$")

# Site sections that look like channel names but are not.
_KICK_RESERVED = {
    "browse", "categories", "category", "following", "search", "video", "videos",
    "clips", "terms-of-service", "privacy-policy", "community-guidelines", "dashboard",
    "settings", "signup", "login", "api", "help", "about", "kick-gaming",
}
_TWITCH_RESERVED = {
    "directory", "videos", "settings", "search", "downloads", "jobs", "p", "store",
    "subscriptions", "inventory", "wallet", "drops", "friends", "messages", "turbo",
    "prime", "login", "signup", "u", "popout", "moderator", "embed",
}


def parse_url(raw: str) -> ParsedUrl:
    """Validate a user-supplied URL and return its canonical form."""
    if not isinstance(raw, str):
        raise UrlError("Paste a link.")
    text = raw.strip()
    if not text:
        raise UrlError("Paste a link.")
    if len(text) > MAX_URL_LENGTH:
        raise UrlError("That link is too long.")
    if any(ch.isspace() or ord(ch) < 32 for ch in text):
        raise UrlError("That doesn't look like a single link.")
    if "://" not in text:
        text = "https://" + text

    parts = urlsplit(text)
    if parts.scheme.lower() not in ("http", "https"):
        raise UrlError("Only http(s) links are supported.")
    if parts.username or parts.password or parts.port:
        raise UrlError("That link isn't supported.")
    host = (parts.hostname or "").lower().rstrip(".")
    segments = [s for s in parts.path.split("/") if s]
    query = parse_qs(parts.query)

    if host in KICK_HOSTS:
        return _parse_kick(segments, query)
    if host in TWITCH_HOSTS:
        return _parse_twitch(host, segments)
    if host in YOUTUBE_HOSTS:
        return _parse_youtube(host, segments, query)
    raise UrlError("Only Kick, Twitch and YouTube links are supported.")


def _parse_kick(seg: list[str], query: dict[str, list[str]]) -> ParsedUrl:
    if len(seg) == 2 and seg[0].lower() == "video" and _UUID_RE.match(seg[1]):
        vid = seg[1].lower()
        return ParsedUrl("kick", "vod", f"https://kick.com/video/{vid}", video_id=vid)
    if not seg or not _CHANNEL_RE.match(seg[0]) or seg[0].lower() in _KICK_RESERVED:
        raise UrlError("Paste a Kick channel or video link, e.g. kick.com/<channel>/videos/<id>.")
    channel = seg[0].lower()
    if len(seg) == 1:
        clip = (query.get("clip") or [""])[0]
        if clip and _KICK_CLIP_RE.match(clip):
            return ParsedUrl("kick", "clip", f"https://kick.com/{channel}/clips/{clip}", channel, clip)
        return ParsedUrl("kick", "channel", f"https://kick.com/{channel}", channel)
    if len(seg) == 2 and seg[1].lower() == "videos":
        return ParsedUrl("kick", "channel", f"https://kick.com/{channel}", channel)
    if len(seg) == 3 and seg[1].lower() == "videos" and _UUID_RE.match(seg[2]):
        vid = seg[2].lower()
        return ParsedUrl("kick", "vod", f"https://kick.com/{channel}/videos/{vid}", channel, vid)
    if len(seg) == 3 and seg[1].lower() == "clips" and _KICK_CLIP_RE.match(seg[2]):
        return ParsedUrl("kick", "clip", f"https://kick.com/{channel}/clips/{seg[2]}", channel, seg[2])
    raise UrlError("That Kick link isn't supported. Use a channel, video or clip link.")


def _parse_twitch(host: str, seg: list[str]) -> ParsedUrl:
    if host == "clips.twitch.tv":
        if len(seg) == 1 and _TWITCH_CLIP_RE.match(seg[0]):
            return ParsedUrl("twitch", "clip", f"https://clips.twitch.tv/{seg[0]}", video_id=seg[0])
        raise UrlError("That Twitch clip link isn't supported.")
    if len(seg) == 2 and seg[0].lower() == "videos" and _DIGITS_RE.match(seg[1]):
        return ParsedUrl("twitch", "vod", f"https://www.twitch.tv/videos/{seg[1]}", video_id=seg[1])
    if not seg or not _TWITCH_CHANNEL_RE.match(seg[0]) or seg[0].lower() in _TWITCH_RESERVED:
        raise UrlError("Paste a Twitch channel or video link, e.g. twitch.tv/videos/<id>.")
    channel = seg[0].lower()
    if len(seg) == 1:
        return ParsedUrl("twitch", "channel", f"https://www.twitch.tv/{channel}", channel)
    if len(seg) == 3 and seg[1].lower() == "clip" and _TWITCH_CLIP_RE.match(seg[2]):
        return ParsedUrl("twitch", "clip", f"https://clips.twitch.tv/{seg[2]}", channel, seg[2])
    if len(seg) == 3 and seg[1].lower() == "v" and _DIGITS_RE.match(seg[2]):
        return ParsedUrl("twitch", "vod", f"https://www.twitch.tv/videos/{seg[2]}", channel, seg[2])
    raise UrlError("That Twitch link isn't supported. Use a channel, video or clip link.")


def _yt_video(vid: str) -> ParsedUrl:
    return ParsedUrl("youtube", "vod", f"https://www.youtube.com/watch?v={vid}", video_id=vid)


def _parse_youtube(host: str, seg: list[str], query: dict[str, list[str]]) -> ParsedUrl:
    if host == "youtu.be":
        if len(seg) == 1 and _YT_ID_RE.match(seg[0]):
            return _yt_video(seg[0])
        raise UrlError("That YouTube link isn't supported.")
    if seg == ["watch"]:
        vid = (query.get("v") or [""])[0]
        if _YT_ID_RE.match(vid):
            return _yt_video(vid)
    elif len(seg) == 2 and seg[0] in ("live", "shorts", "embed") and _YT_ID_RE.match(seg[1]):
        return _yt_video(seg[1])
    elif len(seg) == 2 and seg[1] == "live" and _YT_HANDLE_RE.match(seg[0]):
        return ParsedUrl("youtube", "channel", f"https://www.youtube.com/{seg[0]}/live", seg[0])
    elif len(seg) == 3 and seg[0] == "channel" and seg[2] == "live" and _YT_CHANNEL_ID_RE.match(seg[1]):
        return ParsedUrl("youtube", "channel", f"https://www.youtube.com/channel/{seg[1]}/live", seg[1])
    raise UrlError("Paste a YouTube video link (youtube.com/watch?v=… or youtu.be/…).")
