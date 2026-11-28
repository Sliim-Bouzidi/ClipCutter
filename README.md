# Clip Cutter

Free, open-source clip cutter for **Kick, Twitch and YouTube**, including streams that are **still live**.
Paste a link, pick the seconds, get an exact MP4 (H.264 + AAC, up to 1080p60) that opens in CapCut, Premiere
and other editors. Use the hosted site or run your own copy with Docker.

## Run it locally (3 commands)

You need [Docker](https://docs.docker.com/get-docker/) with Compose.

```bash
git clone https://github.com/Sliim-Bouzidi/ClipCutter.git && cd ClipCutter
cp .env.example .env    # then set SECRET_KEY to a long random value (see below)
docker compose up --build
```

Open http://localhost:3000. To generate a `SECRET_KEY`:
`python -c "import secrets; print(secrets.token_urlsafe(48))"`.

Only the needed seconds are downloaded (`yt-dlp --download-sections`), then re-encoded frame-accurately with
ffmpeg. The whole stream is never downloaded.

```
browser ──► web (Next.js) ──/api/*──► api (FastAPI) ──► redis (queue, job state, rate limits)
                                                         ▲
                       worker ×N  (yt-dlp + ffmpeg) ─────┤  "cut" queue: downloads + encodes
                       worker-fast ×N ───────────────────┤  "probe" queue: link lookups + preview frames
                       cleanup  (deletes files after FILE_TTL_SECONDS)
                       media volume ◄── signed, expiring download URLs served by the api
```

| Service | What it does |
|---|---|
| `web` | Next.js (App Router, TypeScript, Tailwind) UI and legal pages. Locally it also proxies `/api/*` to `api`. |
| `api` | FastAPI. Validates input, enforces limits, enqueues jobs, serves signed downloads. It **never** runs yt-dlp/ffmpeg itself. |
| `worker` | RQ worker on the `cut` queue: `yt-dlp` section download + `ffmpeg` re-encode/concat. |
| `worker-fast` | RQ worker on the `probe` queue: link info and preview frames, so they never wait behind a cut. |
| `cleanup` | Deletes output files older than `FILE_TTL_SECONDS` (default 1 h) and stale temp dirs. |
| `redis` | Queue, job state (all keys have TTLs), rate-limit counters. No persistence. |
| `caddy` (prod only) | HTTPS with automatic Let's Encrypt, routes `/api/*` → api, everything else → web. |

## Features

- Paste a URL → title, thumbnail, duration, live/not-live badge and the available qualities.
- Several clip rows (name, start, end), with **Combine with next** to merge plays into one file (ffmpeg concat filter).
- Quality picker up to 1080p60.
- **Check start / Check end**: plays the 16 s around that moment (same quality as the cut, so what you
  see is what gets cut). Play or drag to the exact frame, press **Set start here** / **Set end here**.
  Useful for live replays, whose clock runs a few seconds behind the live player. Renditions of one
  stream are not time-aligned (Kick's 480p ran ~2 s off its 1080p60), which is why previews never use a
  cheaper quality and are cleared when the quality changes.
- Clip playback uses the Video.js 10 player from Qrayti (Neutral skin, Solar icons): loop, keyboard
  shortcuts (`?`), download.
- No thumbnail from the site (e.g. Kick live replays)? A frame is grabbed from the stream itself.
- Time fields clean themselves as you type: Arabic-Indic digits, `;` (AZERTY), lookalike colons and
  invisible characters are converted or removed.
- Per-job progress (download → encode) and queue position, an inline player and a download button.
- Times accept `75`, `1:15`, `1:02:03.5`, `1h2m3s`, `90s`.

### Live streams

| Site | How live clipping works |
|---|---|
| Kick | `yt-dlp --flat-playlist -J https://kick.com/<channel>/videos`: the entry with `is_live: true` is a seekable replay at `/videos/<id>`. Its clock usually runs about 7 s behind the live player, hence the preview and shift buttons. Paste either the channel URL or the replay URL. |
| Twitch | Paste the channel URL. If the streamer keeps past broadcasts, the in-progress archive VOD is used. If not, the UI explains that it can't be clipped yet. |
| YouTube | yt-dlp can't cut a time range out of a YouTube stream that is still live, so the UI says so clearly. Once the stream ends, the replay is a normal video and works. |

## Quick start (local)

Requirements: Docker with Compose v2.

```bash
cp .env.example .env
# set SECRET_KEY to a long random value:
python -c "import secrets; print(secrets.token_urlsafe(48))"
docker compose up --build
```

Open http://localhost:3000.

> Port 3000 is for local use only. The Next.js proxy trusts the `X-Forwarded-For` header, so don't expose it
> directly to the internet. Use the production setup below, where Caddy sets the client IP.

## Configuration (`.env`)

All settings live in `.env` (template: [`.env.example`](.env.example)). The most important ones:

| Variable | Default | Meaning |
|---|---|---|
| `SECRET_KEY` | (required) | Signs download URLs and hashes IPs. Containers refuse to start with the placeholder value. |
| `MAX_CLIP_SECONDS` | 180 | Max length of one clip. |
| `MAX_JOB_TOTAL_SECONDS` | 600 | Max total length of all clips in one job. |
| `MAX_CLIPS_PER_JOB` | 10 | Clip rows per job. |
| `JOBS_PER_HOUR_PER_IP` | 15 | Cut jobs per IP per hour. |
| `MAX_ACTIVE_JOBS_PER_IP` | 2 | Concurrent jobs per IP. |
| `PROBES_PER_MINUTE_PER_IP` / `PREVIEWS_PER_MINUTE_PER_IP` | 20 / 30 | Link lookups / preview frames per minute. |
| `MAX_QUEUE_SIZE` | 20 | Queued + running cut jobs; above this users get a friendly "busy, try again". |
| `JOB_TIMEOUT_SECONDS` | 900 | Hard timeout per job (the ffmpeg/yt-dlp processes are killed). |
| `FILE_TTL_SECONDS` | 3600 | Files and download links expire after this. |
| `MAX_HEIGHT` / `MAX_FPS` | 1080 / 60 | Quality cap. |
| `CUT_WORKERS` / `FAST_WORKERS` | 2 / 2 | Worker replicas. Each cut worker uses up to `WORKER_CPUS` cores. |
| `PAD_SECONDS`, `X264_CRF`, `X264_PRESET` | 8, 18, veryfast | Cut technique. |
| `YTDLP_PROXY` | (empty) | Proxy for yt-dlp, e.g. a residential proxy (see below). |
| `YTDLP_COOKIES_FILE` | (empty) | e.g. `/secrets/cookies.txt` (put the file in `./secrets/`). |
| `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` | (empty) | Enables the Cloudflare Turnstile captcha on "Cut" when both are set. |
| `CLIENT_IP_HEADER` | `x-forwarded-for` | Use `cf-connecting-ip` when behind the Cloudflare proxy. |
| `CONTACT_EMAIL` | | Shown on the Terms, DMCA and Privacy pages. |

## Deploying on a VPS

1. Get a VPS (4+ vCPU recommended; encoding 1080p60 is CPU-heavy) with Docker installed, and point a DNS
   `A` record (e.g. `clips.example.com`) at it. Open ports 80 and 443.
2. Clone the repo, `cp .env.example .env`, and set `SECRET_KEY`, `DOMAIN`, `ACME_EMAIL` and `CONTACT_EMAIL`.
3. Start:

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
   ```

   Caddy gets a TLS certificate automatically. In this mode only Caddy is reachable from outside; `web` and
   `api` stay on the internal network.
4. Optional: enable Turnstile (create a widget at dash.cloudflare.com → Turnstile, then put both keys in `.env`
   and `docker compose ... up -d`).
5. Logs: `docker compose logs -f worker api`.

Prebuilt images: the GitHub Actions workflow pushes `ghcr.io/<owner>/<repo>-backend` and `-web` on every push to
`main`. To use them instead of building on the server, set `IMAGE_PREFIX=ghcr.io/<owner>/<repo>` and
`IMAGE_TAG=latest` in `.env`, then run `docker compose pull`.

### Read this before going public

- **Datacenter IPs get blocked.** YouTube in particular often answers VPS IPs with "Sign in to confirm you're
  not a bot"; Kick and Twitch can also return 403s. Mitigations, configured in `.env`:
  - `YTDLP_COOKIES_FILE`: export a Netscape `cookies.txt` from a **throwaway** account. That account can get
    flagged.
  - `YTDLP_PROXY`: a residential or rotating proxy. It works best but costs money per GB.
  - Keep yt-dlp up to date (next section).

  Expect breakage anyway: sites change, and a free public downloader is a moving target.
- **Bandwidth.** A 30 s 1080p60 clip is about 15 MB to deliver, plus roughly 2–3× that downloaded from the
  source (padding and the original bitrate). 1,000 clips a day is around 50–60 GB a month of traffic. Pick a VPS
  with generous or unmetered bandwidth, and lower `MAX_HEIGHT`, `JOBS_PER_HOUR_PER_IP` or `MAX_QUEUE_SIZE` if needed.
- **Legal.** The app ships with Terms of Use (users must own or have the rights to what they clip), a
  DMCA/takedown page and a privacy note. Set `CONTACT_EMAIL` to a mailbox you actually read, and act on
  takedown requests. Have the texts reviewed for your jurisdiction.
- **Abuse.** Keep the rate limits, enable Turnstile if bots show up, and consider putting the site behind
  Cloudflare (then set `CLIENT_IP_HEADER=cf-connecting-ip` and firewall the origin to Cloudflare IPs only).

## Updating yt-dlp

Sites change often, and most "it stopped working" problems are fixed by a newer yt-dlp.

- **Pinned (recommended):** set the new version in `.env` (`YTDLP_VERSION=2026.12.xx`, see
  https://pypi.org/project/yt-dlp/#history), then:

  ```bash
  docker compose build worker worker-fast api cleanup
  docker compose up -d
  ```
- **Automatic:** set `YTDLP_AUTO_UPDATE=true`. The workers then `pip install -U "yt-dlp[default]"` on every
  start (`docker compose restart worker worker-fast`). It's faster to fix but less reproducible.
- Check what's running: `docker compose exec worker yt-dlp --version`.

The image also pins ffmpeg (static build `mwader/static-ffmpeg:7.1.1`) and Deno (`denoland/deno:bin-2.5.6`,
the JavaScript runtime yt-dlp needs for YouTube), and installs `curl_cffi` (browser impersonation, which Kick
sometimes requires). Bump them via the `FFMPEG_IMAGE` / `DENO_IMAGE` build args
in `backend/Dockerfile`.

## How a cut works

For each clip `[start, end]`:

1. `yt-dlp -f <fmt> --download-sections "*{start-8}-{end+8}"` downloads only that padded window.
2. `ffmpeg -ss <offset> -i part -t <len> -c:v libx264 -crf 18 -preset veryfast -pix_fmt yuv420p -c:a aac -b:a 192k -ar 48000 -movflags +faststart`
   re-encodes exactly the requested range.
3. Clips chained with **Combine with next** are re-encoded together through the ffmpeg `concat` filter
   (silent audio is inserted for parts without audio).

Safety: URLs are checked against an allow-list (kick.com, twitch.tv, youtube.com, youtu.be) and rebuilt
from the parsed id or channel. Commands are argument lists (no shell). Quality comes from an allow-list.
yt-dlp runs with `--ignore-config`, and users can't pass any yt-dlp options.

## Tests

```bash
# inside the image (includes real ffmpeg encode tests on a synthetic 1080p60 source)
docker compose run --rm --no-deps api test

# or locally
cd backend && python -m venv .venv && .venv/bin/pip install -r requirements-dev.txt && .venv/bin/python -m pytest -q
```

They cover URL validation, time parsing, the cut pipeline (command building, exact 1080p60 + AAC output,
concat, missing audio, timeouts) and the API limits (length, total, rate limit, concurrency, signed URLs).

## Project layout

```
backend/            FastAPI + RQ worker (one image)
  clipper/urls.py       allow-list URL validation
  clipper/timeparse.py  time parsing
  clipper/ytdlp.py      yt-dlp wrapper, live-stream resolution
  clipper/pipeline.py   section download + exact re-encode + concat
  clipper/tasks.py      worker jobs (probe, preview, cut)
  clipper/api.py        HTTP API, limits, signed downloads
  clipper/cleanup.py    file expiry
web/                Next.js UI + legal pages
docker-compose.yml       local stack
docker-compose.prod.yml  + Caddy/HTTPS
Caddyfile
.github/workflows/build.yml
```

## License

Copyright (C) 2026 Slim Bouzidi ([LinkedIn](https://www.linkedin.com/in/slim-bouzidi/), [GitHub](https://github.com/Sliim-Bouzidi)).

Clip Cutter is free software under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). You
may use, modify and self-host it. If you run a modified version as a service that others use over a network,
you must offer those users the source code of your version (the site footer links to it; point
`NEXT_PUBLIC_SOURCE_URL` at your fork).

Third-party parts keep their own licenses: the video player skin is from [Video.js](https://videojs.org)
(Apache-2.0); player icons are [Solar](https://icon-sets.iconify.design/solar/) by 480 Design
(CC BY 4.0); yt-dlp (Unlicense) and FFmpeg (LGPL/GPL) run inside the backend image.

