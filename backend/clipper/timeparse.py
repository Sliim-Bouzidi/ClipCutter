"""Parse and format clip timestamps.

Accepted forms: "75", "75.5", "1:15", "01:02:03", "1:02:03.250", "1h2m3s", "2m", "90s".
"""
from __future__ import annotations

import math
import re
import unicodedata

_UNITS_RE = re.compile(r"^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?$")
_NUM_RE = re.compile(r"^\d+(?:\.\d+)?$")
# Only a sanity bound: the real check is the video's length. A 24/7 YouTube stream's clock counts from when it
# began, which can be years ago (one tested on 2026-11-30 was at 16,196 hours), so a week was too little.
MAX_SECONDS = 20 * 365 * 24 * 3600


class TimeError(ValueError):
    pass


# Lookalike colons, Arabic decimal/comma separators, and Arabic-Indic / Persian digits.
_TRANSLATE = {ord(c): ":" for c in ";：∶ː꞉׃︓﹕"}
_TRANSLATE.update({ord(c): "." for c in ",٫،"})
_TRANSLATE.update({0x0660 + i: str(i) for i in range(10)})
_TRANSLATE.update({0x06F0 + i: str(i) for i in range(10)})
_TRANSLATE.update({0xFF10 + i: str(i) for i in range(10)})


def normalize(text: str) -> str:
    """Strip invisible characters (LRM/RLM, zero-width, spaces) and map lookalike symbols."""
    text = "".join(ch for ch in str(text) if unicodedata.category(ch) not in ("Cf", "Zs", "Cc"))
    return text.translate(_TRANSLATE).strip().lower()


def parse_time(value: str | int | float) -> float:
    if isinstance(value, bool):
        raise TimeError("Invalid time.")
    if isinstance(value, (int, float)):
        seconds = float(value)
    else:
        text = normalize(value)
        if not text:
            raise TimeError("Time is empty.")
        if len(text) > 20:
            raise TimeError("Invalid time.")
        if ":" in text:
            parts = text.split(":")
            if len(parts) > 3 or not all(parts):
                raise TimeError(f"Invalid time: {value!r}")
            if not all(_NUM_RE.match(p) for p in parts) or any("." in p for p in parts[:-1]):
                raise TimeError(f"Invalid time: {value!r}")
            nums = [float(p) for p in parts]
            if any(n >= 60 for n in nums[1:]):
                raise TimeError(f"Minutes and seconds must be below 60: {value!r}")
            seconds = 0.0
            for n in nums:
                seconds = seconds * 60 + n
        elif _NUM_RE.match(text):
            seconds = float(text)
        else:
            m = _UNITS_RE.match(text)
            if not m or not any(m.groups()):
                raise TimeError(f"Invalid time: {value!r}")
            h, mi, s = (float(g) if g else 0.0 for g in m.groups())
            seconds = h * 3600 + mi * 60 + s
    if math.isnan(seconds) or math.isinf(seconds) or seconds < 0:
        raise TimeError("Time must be a positive number.")
    if seconds > MAX_SECONDS:
        raise TimeError("Time is too large.")
    return round(seconds, 3)


def format_time(seconds: float) -> str:
    """Format seconds as H:MM:SS.mmm (hours omitted when zero, ms when whole)."""
    ms_total = int(round(seconds * 1000))
    h, rem = divmod(ms_total, 3_600_000)
    m, rem = divmod(rem, 60_000)
    s, ms = divmod(rem, 1000)
    base = f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"
    return f"{base}.{ms:03d}" if ms else base


def ytdlp_ts(seconds: float) -> str:
    """Timestamp for yt-dlp --download-sections ("*START-END")."""
    return f"{seconds:.3f}"
