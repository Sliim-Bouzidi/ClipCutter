"""Deletes output files older than FILE_TTL_SECONDS and stale work dirs. Runs forever."""
from __future__ import annotations

import logging
import os
import shutil
import time

from .config import settings

log = logging.getLogger("clipper.cleanup")


def sweep(now: float | None = None) -> int:
    now = now or time.time()
    removed = 0
    for root, ttl in ((settings.output_dir, settings.file_ttl_seconds),
                      (settings.work_dir, settings.job_timeout_seconds + 600)):
        if not os.path.isdir(root):
            continue
        for entry in os.scandir(root):
            try:
                if now - entry.stat().st_mtime > ttl:
                    if entry.is_dir(follow_symlinks=False):
                        shutil.rmtree(entry.path, ignore_errors=True)
                    else:
                        os.remove(entry.path)
                    removed += 1
            except FileNotFoundError:
                continue
    return removed


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s cleanup %(message)s")
    from .monitoring import init

    init("cleanup")
    os.makedirs(settings.output_dir, exist_ok=True)
    os.makedirs(settings.work_dir, exist_ok=True)
    interval = int(os.getenv("CLEANUP_INTERVAL_SECONDS", "120"))
    while True:
        n = sweep()
        if n:
            log.info("removed %d expired entries", n)
        time.sleep(interval)


if __name__ == "__main__":
    main()
