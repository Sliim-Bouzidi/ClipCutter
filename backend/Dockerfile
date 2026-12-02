# syntax=docker/dockerfile:1
# One image for the API, the workers and the cleanup task.
ARG PYTHON_VERSION=3.13
ARG FFMPEG_IMAGE=mwader/static-ffmpeg:7.1.1
ARG DENO_IMAGE=denoland/deno:bin-2.5.6

FROM ${FFMPEG_IMAGE} AS ffmpeg
FROM ${DENO_IMAGE} AS deno

FROM python:${PYTHON_VERSION}-slim
# Bump with: docker compose build --build-arg YTDLP_VERSION=2026.12.01  (or set it in .env)
ARG YTDLP_VERSION=2026.11.23

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    DATA_DIR=/data

COPY --from=ffmpeg /ffmpeg /ffprobe /usr/local/bin/
# Deno is the JavaScript runtime yt-dlp uses to solve YouTube's player challenges.
COPY --from=deno /deno /usr/local/bin/deno

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates tini \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 10001 app \
 && mkdir -p /data/out /data/work && chown -R app:app /data

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt "yt-dlp[default,curl-cffi]==${YTDLP_VERSION}"

COPY clipper ./clipper
COPY tests ./tests
COPY pyproject.toml requirements-dev.txt docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh
# Which build this is (/api/version): open pages tell their visitor to reload when it changes.
RUN date +%s > BUILD_ID

USER app
VOLUME ["/data"]
EXPOSE 8000
ENTRYPOINT ["/usr/bin/tini", "--", "/app/docker-entrypoint.sh"]
CMD ["api"]
