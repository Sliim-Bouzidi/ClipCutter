import dataclasses
import importlib

import sentry_sdk

from clipper import monitoring
from clipper.config import settings


def test_off_without_a_dsn(monkeypatch):
    monkeypatch.setattr(monitoring, "settings", dataclasses.replace(settings, sentry_dsn=""))
    assert monitoring.init("api") is False


def test_on_with_a_dsn(monkeypatch):
    monkeypatch.setattr(monitoring, "settings",
                        dataclasses.replace(settings, sentry_dsn="https://public@o0.ingest.sentry.io/0"))
    monkeypatch.setenv("IMAGE_TAG", "abc123")
    try:
        assert monitoring.init("worker") is True
        client = sentry_sdk.get_client()
        assert client.is_active()
        assert client.options["release"] == "abc123" and client.options["server_name"] == "worker"
    finally:
        sentry_sdk.init(dsn=None)  # back off, for the other tests


def test_the_worker_settings_module_loads(monkeypatch):
    # docker-entrypoint.sh starts workers with `rq worker -c clipper.rq_settings`.
    monkeypatch.setattr(monitoring, "settings", dataclasses.replace(settings, sentry_dsn=""))
    importlib.import_module("clipper.rq_settings")
