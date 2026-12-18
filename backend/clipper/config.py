"""All configuration comes from environment variables (see .env.example)."""
from __future__ import annotations

import os
from dataclasses import dataclass, field


def _int(name: str, default: int) -> int:
    raw = os.getenv(name)
    return int(raw) if raw not in (None, "") else default


def _float(name: str, default: float) -> float:
    raw = os.getenv(name)
    return float(raw) if raw not in (None, "") else default


def _bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw in (None, ""):
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _str(name: str, default: str = "") -> str:
    return os.getenv(name, default) or default


@dataclass(frozen=True)
class Settings:
    redis_url: str = field(default_factory=lambda: _str("REDIS_URL", "redis://redis:6379/0"))
    secret_key: str = field(default_factory=lambda: _str("SECRET_KEY", "dev-insecure-change-me"))
    data_dir: str = field(default_factory=lambda: _str("DATA_DIR", "/data"))
    public_base_url: str = field(default_factory=lambda: _str("PUBLIC_BASE_URL", ""))

    # Limits
    max_clip_seconds: int = field(default_factory=lambda: _int("MAX_CLIP_SECONDS", 180))
    max_job_total_seconds: int = field(default_factory=lambda: _int("MAX_JOB_TOTAL_SECONDS", 600))
    max_clips_per_job: int = field(default_factory=lambda: _int("MAX_CLIPS_PER_JOB", 10))
    max_queue_size: int = field(default_factory=lambda: _int("MAX_QUEUE_SIZE", 20))
    max_active_jobs_per_ip: int = field(default_factory=lambda: _int("MAX_ACTIVE_JOBS_PER_IP", 2))
    jobs_per_hour_per_ip: int = field(default_factory=lambda: _int("JOBS_PER_HOUR_PER_IP", 15))
    probes_per_minute_per_ip: int = field(default_factory=lambda: _int("PROBES_PER_MINUTE_PER_IP", 20))
    previews_per_minute_per_ip: int = field(default_factory=lambda: _int("PREVIEWS_PER_MINUTE_PER_IP", 30))
    job_timeout_seconds: int = field(default_factory=lambda: _int("JOB_TIMEOUT_SECONDS", 1200))
    probe_timeout_seconds: int = field(default_factory=lambda: _int("PROBE_TIMEOUT_SECONDS", 60))
    file_ttl_seconds: int = field(default_factory=lambda: _int("FILE_TTL_SECONDS", 3600))
    max_height: int = field(default_factory=lambda: _int("MAX_HEIGHT", 1080))
    max_fps: int = field(default_factory=lambda: _int("MAX_FPS", 60))

    # Cut technique
    pad_seconds: float = field(default_factory=lambda: _float("PAD_SECONDS", 8.0))
    # Every clip is re-encoded (frame-exact cuts), so this is how much of the source's detail survives.
    # CRF 18 + veryfast lost ~3 VMAF points on a 1080p60 YouTube clip (93.8 -> 90.8: visibly soft, "looks
    # 720p"); CRF 16 + faster keeps it at ~93.3 for ~1x the clip's length of encoding on 2 CPUs (veryfast:
    # ~0.6x) and ~1.5x the file size.
    x264_crf: int = field(default_factory=lambda: _int("X264_CRF", 16))
    x264_preset: str = field(default_factory=lambda: _str("X264_PRESET", "faster"))

    # yt-dlp network options (datacenter IPs often get blocked)
    ytdlp_proxy: str = field(default_factory=lambda: _str("YTDLP_PROXY", ""))
    # Error reports (monitoring.py): off when empty.
    sentry_dsn: str = field(default_factory=lambda: _str("SENTRY_DSN", ""))
    ytdlp_cookies_file: str = field(default_factory=lambda: _str("YTDLP_COOKIES_FILE", ""))
    ytdlp_extra_sleep: float = field(default_factory=lambda: _float("YTDLP_SLEEP_REQUESTS", 0))

    # Abuse protection
    turnstile_site_key: str = field(default_factory=lambda: _str("TURNSTILE_SITE_KEY", ""))
    turnstile_secret_key: str = field(default_factory=lambda: _str("TURNSTILE_SECRET_KEY", ""))
    # The MCP endpoint (/mcp) for AI agents. It skips the captcha (agents can't solve one), so it can be
    # switched off; the per-IP limits apply to it like to the site.
    mcp_enabled: bool = field(default_factory=lambda: _bool("MCP_ENABLED", True))
    client_ip_header: str = field(default_factory=lambda: _str("CLIENT_IP_HEADER", "x-forwarded-for"))

    # Legal
    contact_email: str = field(default_factory=lambda: _str("CONTACT_EMAIL", "abuse@example.com"))
    site_name: str = field(default_factory=lambda: _str("SITE_NAME", "Clip Cutter"))

    @property
    def turnstile_enabled(self) -> bool:
        return bool(self.turnstile_site_key and self.turnstile_secret_key)

    @property
    def output_dir(self) -> str:
        return os.path.join(self.data_dir, "out")

    @property
    def work_dir(self) -> str:
        return os.path.join(self.data_dir, "work")


settings = Settings()
