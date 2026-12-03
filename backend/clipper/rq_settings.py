"""Settings module for `rq worker -c clipper.rq_settings` (docker-entrypoint.sh).

RQ imports it in the worker before any job runs, so error reports (monitoring.py) are on in every job's process:
Sentry's RQ integration reports a job that fails with an unexpected error, and sends it before the job's
process exits.
"""
from .monitoring import init

init("worker")
