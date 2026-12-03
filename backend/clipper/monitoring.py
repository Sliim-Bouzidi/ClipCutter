"""Error reports to Sentry: an email with the error, where it happened and how often. Off until SENTRY_DSN is set.

The DSN comes from Key Vault (secret sentry-dsn), like the other secrets (deploy/render-env.sh). Only unexpected
errors are reported: the messages users already see (a private video, a time out of range) are not errors here.
No request bodies, cookies or IP addresses are sent (Sentry's default without send_default_pii).
"""
from __future__ import annotations

import os

from .config import settings


def init(component: str) -> bool:
    """Start reporting for this process (api, worker or cleanup). Returns whether reporting is on."""
    if not settings.sentry_dsn:
        return False
    import sentry_sdk  # only loaded when reporting is on

    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=os.getenv("SENTRY_ENVIRONMENT", "production"),
        release=os.getenv("IMAGE_TAG") or None,
        server_name=component,
        traces_sample_rate=0.0,  # errors only: no performance tracing
    )
    return True
