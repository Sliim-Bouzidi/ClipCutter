<p align="center">
  <img src="docs/images/banner.jpg" alt="Clip Cutter: cut the play, not the whole stream" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-1fe65a?style=flat-square"></a>
  <img alt="Docker Compose" src="https://img.shields.io/badge/run%20with-docker%20compose-2496ED?style=flat-square&logo=docker&logoColor=white">
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=next.js">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-Python-009688?style=flat-square&logo=fastapi&logoColor=white">
  <img alt="Kick, Twitch, YouTube" src="https://img.shields.io/badge/sources-Kick%20%C2%B7%20Twitch%20%C2%B7%20YouTube-53FC18?style=flat-square">
</p>

# Clip Cutter

Free, open-source clip cutter for **Kick, Twitch and YouTube**, including streams that are **still live**.
Paste a link, pick the seconds, get an exact MP4 (H.264 + AAC, up to 1080p60) that opens in CapCut, Premiere
and other editors. Use the hosted site or run your own copy with Docker.

**Use it now: [clip-cutter.app](https://clip-cutter.app)**

<table>
  <tr>
    <td width="74%"><img src="docs/images/landing-desktop.jpg" alt="Clip Cutter on desktop"></td>
    <td width="26%"><img src="docs/images/landing-phone.jpg" alt="Clip Cutter on a phone"></td>
  </tr>
  <tr>
    <td align="center"><sub>Desktop</sub></td>
    <td align="center"><sub>Phone</sub></td>
  </tr>
</table>

## Run it locally (3 commands)

You need [Docker](https://docs.docker.com/get-docker/) with Compose.

```bash
git clone https://github.com/Sliim-Bouzidi/ClipCutter.git && cd ClipCutter
cp .env.example .env    # then set SECRET_KEY to a long random value (see below)
docker compose up --build
```

Open http://localhost:3000. To generate a `SECRET_KEY`:
`python -c "import secrets; print(secrets.token_urlsafe(48))"`.

## How it works

Only the needed seconds are downloaded (`yt-dlp --download-sections`), then re-encoded frame-accurately with
ffmpeg. The whole stream is never downloaded.

### Architecture

Diagrams of the full infrastructure (GitHub Actions, registry, Azure), the Azure resources and the life of a clip:
**[docs/architecture](docs/architecture/README.md)**.

```mermaid
flowchart LR
    U(["Browser"]) -->|"HTTPS"| C["Caddy<br/><sub>prod only: TLS</sub>"]
    C -->|"/*"| W["web<br/><sub>Next.js UI</sub>"]
    C -->|"/api/*"| A["api<br/><sub>FastAPI: validate,<br/>limit, enqueue</sub>"]
    W -.->|"/api/* (local dev proxy)"| A
    A <-->|"jobs, state,<br/>rate limits"| R[("Redis")]
    R -->|"cut queue"| WC["worker × N<br/><sub>yt-dlp + ffmpeg</sub>"]
    R -->|"probe queue"| WF["worker-fast × N<br/><sub>link info, previews</sub>"]
    WC -->|"writes MP4"| V[("media volume")]
    WF -->|"previews,<br/>thumbnails"| V
    A -->|"signed, expiring<br/>download links"| V
    CL["cleanup"] -->|"deletes after 1 h"| V
    WC & WF -->|"only the needed seconds"| S{{"Kick · Twitch · YouTube"}}

    classDef app fill:#0d1f14,stroke:#1fe65a,color:#e7e9ee
    classDef store fill:#111827,stroke:#6b7280,color:#e7e9ee
    classDef ext fill:#1a1325,stroke:#9146ff,color:#e7e9ee
    class W,A,WC,WF,CL,C app
    class R,V store
    class S ext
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
- **Preview clip**: plays the whole clip with 8 s extra on each side (same quality as the cut, so what you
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

```mermaid
flowchart TD
    L["Pasted link"] --> K{"Which site?"}
    K -->|"Kick channel"| K1["List the channel's videos"]
    K1 --> K2{"An entry with<br/>is_live: true?"}
    K2 -->|"yes"| K3["Yes: clip its seekable live replay<br/><sub>clock ~7 s behind the player: use Preview clip</sub>"]
    K2 -->|"no"| K4["No: not live, paste a VOD link"]
    K -->|"Twitch channel"| T1{"In-progress archive VOD?<br/><sub>needs 'store past broadcasts'</sub>"}
    T1 -->|"yes"| T2["Yes: clip the archive"]
    T1 -->|"no"| T3["No: explain there is no replay yet"]
    K -->|"YouTube live"| Y1["Partly: clip its recent part from the HLS window<br/><sub>~30 s from a datacenter, ~1 h from a home IP; older: wait for the replay</sub>"]
    K -->|"Any VOD / replay"| V1["Yes: clip normally"]
```

| Site | How live clipping works |
|---|---|
| Kick | `yt-dlp --flat-playlist -J https://kick.com/<channel>/videos`: the entry with `is_live: true` is a seekable replay at `/videos/<id>`. Its clock usually runs about 7 s behind the live player, hence the preview and shift buttons. Paste either the channel URL or the replay URL. |
| Twitch | Paste the channel URL. If the streamer keeps past broadcasts, the in-progress archive VOD is used. If not, the UI explains that it can't be clipped yet. |
| YouTube | yt-dlp can't cut part of a live YouTube stream, so `youtube_live.py` reads YouTube's live HLS playlist (5 s segments with timestamps) and downloads only the segments needed. How far back that reaches depends on the server's IP: measured **~30 s from the Azure server** (with cookies), ~1 h from a home connection. The page shows the real "Clip from" time. Anything older: clip the replay once the stream ends (then it's a normal video). |

## Quick start (local)

See [Run it locally](#run-it-locally-3-commands) at the top.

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

## Deploy on Azure with Terraform (Azure for Students: no card)

`infra/terraform/azure` creates everything: resource group, network, firewall (22/80/443), a static public IP and
an Ubuntu 24.04 **Standard_B2s** VM (2 vCPU, 4 GB; about $30–40 a month of the $100 student credit). On its first
boot the VM runs `deploy/install.sh`, so the site comes up on its own about 10 minutes after `apply`.

Easiest from **Azure Cloud Shell** (the `>_` icon in the portal, Bash): Terraform and the Azure CLI are already
installed and signed in.

```bash
git clone https://github.com/Sliim-Bouzidi/ClipCutter.git && cd ClipCutter/infra/terraform/azure
ssh-keygen -t ed25519 -f ~/.ssh/clipcutter -N ""          # the key for SSH and for GitHub deployments
cp terraform.tfvars.example terraform.tfvars
# fill in terraform.tfvars:
#   subscription_id = (az account show --query id -o tsv)
#   email           = you@esprit.tn
#   ssh_public_key  = (cat ~/.ssh/clipcutter.pub)
terraform init
terraform apply
```

**Terraform state** lives in Azure Storage (`backend "azurerm"` in `versions.tf`): one shared copy, locked
during an apply, versioned with 30-day undo, and reached with your Entra ID login (shared keys are turned off).
It is set up once, outside Terraform, since Terraform can't store the state of its own state storage:

```bash
az group create -n clipcutter-tfstate-rg -l swedencentral
az storage account create -n <unique-name> -g clipcutter-tfstate-rg --sku Standard_LRS \
  --min-tls-version TLS1_2 --allow-blob-public-access false --allow-shared-key-access false
az storage account blob-service-properties update --account-name <unique-name> -g clipcutter-tfstate-rg \
  --enable-versioning true --enable-delete-retention true --delete-retention-days 30
az role assignment create --assignee "$(az ad signed-in-user show --query id -o tsv)" \
  --role "Storage Blob Data Contributor" --scope "$(az storage account show -n <unique-name> --query id -o tsv)"
az storage container create -n tfstate --account-name <unique-name> --auth-mode login
```

Then put the account name in `versions.tf`. Its own resource group means `terraform destroy` never deletes it.

It prints the site URL (`https://clipcutter.<region>.cloudapp.azure.com`, a free Azure name; set `dns_label` to change it), the SSH command and the GitHub settings for CD.
Follow the first boot with `ssh -i ~/.ssh/clipcutter azureuser@<ip>` then
`tail -f /var/log/clipcutter-install.log`. If your student subscription refuses `italynorth`, set
`location = "francecentral"` (or `westeurope`). `terraform destroy` removes everything.

**Your own domain** (e.g. a free one from the GitHub Student Pack): add an `A` record for it pointing at the
VM's IP, and a `www` `CNAME` to the Azure name. Once they resolve, set these in `deploy/prod.env` and push:

```
DOMAIN=clip-cutter.app
REDIRECT_FROM=www.clip-cutter.app, clipcutter.swedencentral.cloudapp.azure.com
```

Caddy gets a certificate for every name, and the others redirect to `DOMAIN` permanently, so old links keep
working.

To save credit, stop the VM from the portal (**Stop**, which deallocates it); shutting down from inside Linux
keeps billing.

## Continuous deployment (GitHub Actions)

Same shape as Qrayti's pipeline:

| Workflow | When | What |
|---|---|---|
| `ci.yml` | every pull request, and first stage of CD | backend tests with real ffmpeg, web build, compose/shell/Terraform checks |
| `cd.yml` | every push to `main` (not docs/Terraform-only) | CI → build `backend` and `web` images tagged by commit → **Trivy** scan (critical CVEs block) → publish to `ghcr.io/sliim-bouzidi/clipcutter-*` → SSH to the server → `deploy/deploy.sh`: `.env` from `prod.env` + **Key Vault**, pull, start, health check over HTTPS, **automatic rollback** to the previous version on failure |
| `terraform.yml` | pull requests touching `infra/terraform/`, `main`, every Monday | `terraform plan` against Azure via **OIDC** (read-only); fails on drift |

Deployments stay off until you set these in **GitHub → Settings → Secrets and variables → Actions**
(`terraform apply` prints the values):

| Kind | Name | Value |
|---|---|---|
| Variable | `DEPLOY_HOST` | the VM's public IP (delete it to pause deployments) |
| Variable | `DEPLOY_USER` | `azureuser` (default) |
| Variable | `DEPLOY_KNOWN_HOSTS` | output of `ssh-keyscan -t ed25519 <ip>` (the server's identity) |
| Secret | `DEPLOY_SSH_KEY` | the private key: `cat ~/.ssh/clipcutter` |

### Settings and secrets

The server's `.env` is rebuilt on every deploy by `deploy/render-env.sh`, from two places:

- **Settings** (domain, limits, worker counts...) in [`deploy/prod.env`](deploy/prod.env): public and reviewed
  like code. Change one and push.
- **Secrets** in Azure **Key Vault** (`clipcutter-kv-87c7e5`, created by Terraform). The VM reads them with its
  own **managed identity**: Azure gives it a short-lived token, so no password, key or token is stored on the
  server or in GitHub to get them. Terraform never sees the values either, so they are not in its state.

| Key Vault secret | Becomes | |
|---|---|---|
| `secret-key` | `SECRET_KEY` | required |
| `contact-email` | `CONTACT_EMAIL` | required |
| `acme-email` | `ACME_EMAIL` | required |
| `ytdlp-proxy` | `YTDLP_PROXY` | optional |
| `turnstile-secret-key` | `TURNSTILE_SECRET_KEY` | optional |
| `ytdlp-cookies` | `secrets/cookies.txt` | optional: a `cookies.txt` from a **throwaway** Google account, so YouTube works from the datacenter IP |

Change one, then redeploy (Actions → CD → Run workflow):

```bash
az keyvault secret set --vault-name clipcutter-kv-87c7e5 -n ytdlp-cookies -f cookies.txt
az keyvault secret set --vault-name clipcutter-kv-87c7e5 -n secret-key \
  --value "$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
```

If a required secret is missing or the vault can't be reached, the deploy stops before touching `.env`.

### Terraform plan with OIDC

`terraform.yml` runs `terraform plan` on pull requests that touch `infra/terraform/`, on `main`, and every
Monday, where a difference means someone changed Azure by hand (drift) and fails the run. It signs in with
**OIDC**: GitHub issues a short-lived token that Azure trusts for this repository only (`github-oidc.tf`), so no
Azure credential is stored in GitHub. That identity can read, never change. `terraform apply` prints the values:

| Kind | Name | Value |
|---|---|---|
| Variable | `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `KEY_VAULT_ADMIN_OBJECT_ID` | `terraform output github_oidc_settings` |
| Variable | `TF_LOCATION`, `TF_VM_SIZE`, `TF_DOMAIN` | the same values as your `terraform.tfvars` |
| Secret | `TF_EMAIL` | the `email` from your `terraform.tfvars` |

Also create an environment named `production` (Settings → Environments); add required reviewers there if you
want to approve each deployment. Tip: make the two `clipcutter-*` packages public on GitHub (Packages →
package settings) so a fresh server can pull them without logging in; `install.sh` then skips building.
Dependabot (`.github/dependabot.yml`) proposes weekly updates for actions, Python, npm and base images.

## Deploy for free on Oracle Cloud (about 15 minutes)

1. Sign up at [cloud.oracle.com](https://www.oracle.com/cloud/free/) (Always Free; a card is asked for
   verification only).
2. **Create a VM:** Compute → Instances → Create. Image **Ubuntu 24.04**, shape **Ampere VM.Standard.A1.Flex**
   with **4 OCPUs / 24 GB** (all within Always Free). Add your SSH key, create it, note the **public IP**.
   If it says "out of capacity", retry later or pick another availability domain.
3. **Open the ports:** on the instance page → Subnet → Security List → Add Ingress Rules: source `0.0.0.0/0`,
   TCP, destination ports `80,443`.
4. **SSH in and run one command** (use your email; it's for the HTTPS certificate and the takedown contact):

   ```bash
   ssh ubuntu@YOUR_PUBLIC_IP
   curl -fsSL https://raw.githubusercontent.com/Sliim-Bouzidi/ClipCutter/main/deploy/install.sh | bash -s -- you@example.com
   ```

   It installs Docker, opens the server firewall, writes `.env` with a new random `SECRET_KEY`, and starts
   everything with HTTPS at `https://YOUR-IP-WITH-DASHES.sslip.io` (no domain needed). Add your own domain as a
   second argument once its DNS points at the server. Run the same command again to update.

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

Prebuilt images: the CD workflow pushes `ghcr.io/sliim-bouzidi/clipcutter-backend` and `-web` on every push to
`main`. To use them instead of building on the server, set `IMAGE_PREFIX=ghcr.io/sliim-bouzidi/clipcutter` and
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

### Life of a clip

```mermaid
sequenceDiagram
    autonumber
    actor U as You
    participant W as web
    participant A as api
    participant Q as Redis queues
    participant F as worker-fast
    participant C as worker
    participant S as Kick / Twitch / YouTube

    U->>W: paste a link
    W->>A: POST /api/probe
    A->>Q: enqueue lookup (probe queue)
    Q->>F: run
    F->>S: yt-dlp -J (title, length, qualities, live?)
    F-->>W: video card (+ a stream frame if there is no thumbnail)
    U->>W: type rough start / end, press "Preview clip"
    W->>A: POST /api/preview
    Q->>F: download start-8 s → end+8 s, same quality as the cut
    F-->>U: playable 720p preview → "Set start / end here"
    U->>W: press Cut
    W->>A: POST /api/jobs (limits, rate limit, captcha checked)
    A->>Q: enqueue cut (cut queue)
    Q->>C: run
    C->>S: yt-dlp --download-sections (padded window only)
    C->>C: ffmpeg exact re-encode (and concat for combined plays)
    C-->>U: progress, then a signed 1-hour download link
```

### The padded window

Each clip `[start, end]` is downloaded with 8 s of padding on both sides, then cut exactly. The padding
absorbs keyframe and segment boundaries, so the first frame of the MP4 is exactly `start`.

```mermaid
flowchart LR
    subgraph D["downloaded by yt-dlp --download-sections"]
        direction LR
        P1["8 s padding"] --- K["your clip<br/>start → end"] --- P2["8 s padding"]
    end
    D --> E["ffmpeg -ss offset -t length<br/>libx264 CRF 18 · AAC 192k · faststart"] --> O(["exact MP4"])
    style K fill:#0d1f14,stroke:#1fe65a,color:#e7e9ee
```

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
deploy/install.sh        one-command server install (also run by the VM's first boot)
deploy/deploy.sh         server side of CD: pull, start, health check, rollback
infra/terraform/azure/   Azure VM, network, firewall, public IP
.github/workflows/ci.yml   tests and checks (pull requests + first stage of CD)
.github/workflows/cd.yml   build, scan, publish, deploy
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

