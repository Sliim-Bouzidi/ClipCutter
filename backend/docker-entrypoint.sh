#!/bin/sh
set -e
mkdir -p "${DATA_DIR:-/data}/out" "${DATA_DIR:-/data}/work"

case "$1" in api|worker|cleanup)
  case "${SECRET_KEY:-}" in ""|change-me|dev-insecure-change-me)
    echo "ERROR: set SECRET_KEY in .env to a long random value (see .env.example)." >&2
    exit 1;;
  esac;;
esac

# Optional: pull the newest yt-dlp at container start (sites change often).
if [ "${YTDLP_AUTO_UPDATE:-false}" = "true" ] && [ "$1" != "api" ]; then
  echo "Updating yt-dlp..."
  pip install --user --quiet --upgrade "yt-dlp[default,curl-cffi]" || echo "yt-dlp update failed, using built-in version"
  export PATH="$HOME/.local/bin:$PATH"
fi

case "$1" in
  api)
    exec uvicorn clipper.api:app --host 0.0.0.0 --port 8000 \
      --no-server-header --workers "${API_WORKERS:-2}"
    ;;
  worker)
    shift
    # Queues to listen on, e.g. "worker cut" or "worker probe".
    exec rq worker --url "${REDIS_URL:-redis://redis:6379/0}" -c clipper.rq_settings --with-scheduler "${@:-cut}"
    ;;
  cleanup)
    exec python -m clipper.cleanup
    ;;
  test)
    shift
    pip install --user --quiet -r requirements-dev.txt && exec python -m pytest -q "$@"
    ;;
  *)
    exec "$@"
    ;;
esac
