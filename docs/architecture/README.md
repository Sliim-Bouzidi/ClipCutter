# Architecture

How Clip Cutter is built, shipped and run: from a `git push` to an MP4 in your hands.
Three diagrams, each with the short version of what it shows.

- [Full infrastructure](#full-infrastructure): GitHub, CI/CD, the image registry and the Azure VM
- [Azure resources](#azure-resources): what Terraform creates in Azure
- [Life of a clip](#life-of-a-clip): what happens on the server for one cut
- [Security, in short](#security-in-short)

## Full infrastructure

![Full infrastructure: developer, GitHub, GitHub Actions CI and CD, GitHub Container Registry, and the Azure VM running Docker Compose](full-infrastructure.svg)

**Delivery.** Everything starts with a push to `main`.

| Step | Where | What happens |
|---|---|---|
| CI | `.github/workflows/ci.yml` | Runs on every push and pull request. Works out what changed, then runs the backend tests (with real ffmpeg encodes) and the web build (types + Next.js). |
| CD | `.github/workflows/cd.yml` | Only after CI passes on `main`. Builds the `backend` and `web` images, scans them with **Trivy** (critical CVEs block the release), and publishes them to the **GitHub Container Registry**, tagged with the commit SHA. An image whose code did not change is re-tagged, not rebuilt. |
| Deploy | `deploy/deploy.sh` | CD connects to the server over SSH and runs the deploy script: build `.env` from `deploy/prod.env` (settings) and **Key Vault** (secrets), pull that commit's images, replace web + api first, then the workers, and check the site answers over HTTPS. If it does not, the previous version comes back automatically. |

Docs-only, asset-only and Terraform-only commits do not deploy anything.

**Runtime.** One Ubuntu 24.04 VM in Azure runs the whole app with Docker Compose
(`docker-compose.yml` + `docker-compose.prod.yml`):

| Container | Role |
|---|---|
| `caddy` | The only thing exposed to the internet. HTTPS with automatic Let's Encrypt certificates, security headers, compression. Routes `/api/*` and `/mcp` to `api`, everything else to `web`. |
| `web` | Next.js: the site, the clip picker and the docs at `/docs`. |
| `api` | FastAPI: validates input, applies per-IP rate limits, queues jobs and serves finished files through signed links. Also serves the **MCP endpoint** for AI agents (`/mcp`). It never downloads or encodes anything itself. |
| `worker-fast` ×2 | RQ workers on the `probe` queue: link lookups and preview frames, so they never wait behind a cut. |
| `worker` ×2 | RQ workers on the `cut` queue: `yt-dlp` section downloads and `ffmpeg` re-encodes. A running cut is allowed to finish during a deploy. |
| `redis` | Queues, job state and rate-limit counters. Every key expires; nothing is persisted to disk. |
| `cleanup` | Deletes finished files after one hour. |

Visitors use the site in a browser. AI agents connect to `https://clip-cutter.app/mcp` and use the
same pipeline through three tools: `probe_video`, `cut_clip` and `get_clip_status`.

## Azure resources

![Azure resources created by Terraform: resource group, virtual network, subnet, network security group, VM, public IP, Key Vault and identities](azure-resources.svg)

Everything in Azure is defined in [`infra/terraform/azure`](../../infra/terraform/azure) and created by one
`terraform apply` from the admin's machine:

- **Resource group** holding everything below, so `terraform destroy` removes it all.
- **Virtual network + subnet** with a private address space.
- **Network security group**: HTTP/HTTPS (and HTTP/3) open to everyone, SSH restricted to the admin, everything else denied.
- **Linux VM** (Ubuntu 24.04 LTS) with a managed SSD OS disk, a NIC, and a **static public IP** with an Azure DNS label. **cloud-init** installs Docker and the app on first boot.
- **Key Vault** (RBAC, soft delete) for application secrets. The VM reads them with its own **system-assigned managed identity**, so no application secret lives in git or in GitHub.
- **GitHub OIDC identity**: a user-assigned identity that GitHub Actions signs in as with a short-lived OIDC token. It can only *read* (Reader on the resource group, plus the Terraform state), which lets `terraform plan` run on pull requests and every week to catch drift. Applying changes stays a deliberate step on the admin's machine.
- **Terraform state** lives in a storage account (created once, outside this configuration), accessed with Entra ID, never with a storage key.

## Life of a clip

![Life of a clip: probe, queue, worker, yt-dlp and ffmpeg, signed download link](clip-flow.svg)

1. **Paste a link.** The browser (or an agent's `probe_video`) calls `POST /api/probe`.
2. **Validate and queue.** The api checks the site is supported and the per-IP limits, then queues a probe job in Redis.
3. **Probe.** `worker-fast` asks yt-dlp for the title, length and formats, without downloading video. Preview frames work the same way.
4. **Cut request.** `POST /api/jobs` with start and end times (or `cut_clip` for agents).
5. **Cut.** A `worker` downloads only the needed seconds plus a small pad (`yt-dlp --download-sections`), then ffmpeg re-encodes frame-accurately to H.264 + AAC and joins plays marked "combine".
6. **Store.** The MP4 is written to the media volume and the job gets a signed link that expires.
7. **Download.** The client polls the job, then downloads the file. The api checks the HMAC signature before streaming it.
8. **Clean up.** After an hour the file is deleted.

More detail on the cut itself (the padded window, live streams): [How a cut works](../../README.md#how-a-cut-works).

## Security, in short

- Only ports 80 and 443 are open to the internet; SSH is restricted and key-only.
- Caddy is the single entry point: HTTPS everywhere, HSTS and security headers, small request bodies, real client IPs for rate limiting, no query strings in logs.
- Secrets live in **Key Vault** (read by the VM's managed identity) and **GitHub Actions secrets**; none are in this repository.
- GitHub reaches Azure through **OIDC** with read-only rights; images are scanned with **Trivy** before they ship; every deploy is health-checked with automatic rollback.
- Downloads use signed, expiring links, and nothing is kept longer than an hour.

<sub>The diagrams are hand-written SVG with redrawn icons in the Azure style.</sub>
