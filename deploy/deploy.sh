#!/usr/bin/env bash
# Runs ON THE SERVER, started by .github/workflows/cd.yml. Reads the ghcr.io token from stdin.
#
#   Usage: deploy.sh <commit-sha> <github-user>
#
# Pulls that commit's images, starts everything, and checks the site answers over HTTPS.
# If it does not, the previously deployed version comes back and the deployment fails.
set -euo pipefail

tag=$1
registry_user=$2
root=/opt/clipcutter
prefix=ghcr.io/sliim-bouzidi/clipcutter

cd "$root"
# Settings from deploy/prod.env (git) + secrets from Key Vault (the VM's managed identity). A server
# without a vault (KEY_VAULT_NAME empty, e.g. one set up with install.sh alone) keeps its own .env.
if grep -q '^KEY_VAULT_NAME=.' deploy/prod.env 2>/dev/null; then
  bash deploy/render-env.sh
fi
if [ ! -f .env ]; then
  echo "Missing $root/.env: run deploy/install.sh once on this server, or set KEY_VAULT_NAME in deploy/prod.env." >&2
  exit 1
fi

compose() { docker compose -f docker-compose.yml -f docker-compose.prod.yml "$@"; }

# The token only lives for this workflow run; log out again at the end whatever happens.
docker login ghcr.io -u "$registry_user" --password-stdin >/dev/null
trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT

domain=$(sed -n 's/^DOMAIN=//p' .env | tail -n 1)
previous=$(cat .deployed_tag 2>/dev/null || true)

# The site first, the workers after. Replacing everything in one `compose up` stopped the website and API
# while compose waited (up to stop_grace_period, 5 min) for busy workers to finish their jobs: on
# 2026-11-29 the site was down ~10 minutes that way. Now web + api are replaced alone and checked, and
# only then the workers; Caddy retries upstreams for 30 s (Caddyfile), so the short swap shows no error.
# pick_tag SERVICE IMAGE TAG: the tag SERVICE should run. When TAG names the very image the service already
# runs (its code didn't change, CD only re-tagged it), the running tag is kept: compose then sees no change
# and leaves those containers alone, so a web-only deploy doesn't restart the API or busy workers.
pick_tag() {
  local container
  container=$(compose ps -q "$1" 2>/dev/null | head -n 1)
  if [ -n "$container" ] &&
    [ "$(docker inspect -f '{{.Image}}' "$container")" = "$(docker image inspect -f '{{.Id}}' "$prefix-$2:$3" 2>/dev/null)" ]; then
    docker inspect -f '{{.Config.Image}}' "$container" | sed 's/.*://'
  else
    echo "$3"
  fi
}

start_site() {
  # Shell values win over .env, so this selects the commit's images.
  export IMAGE_PREFIX=$prefix IMAGE_TAG=$1
  unset BACKEND_TAG WEB_TAG
  compose pull --quiet api web
  BACKEND_TAG=$(pick_tag api backend "$1")
  WEB_TAG=$(pick_tag web web "$1")
  export BACKEND_TAG WEB_TAG
  echo "==> backend image: $BACKEND_TAG, web image: $WEB_TAG"
  # A fresh server: start the shared services, leaving running ones alone.
  compose up -d --no-build --no-recreate redis caddy
  compose up -d --no-build --no-deps --wait --wait-timeout 180 api web
  # The Caddyfile was copied over in place; Caddy only reads it on start or reload (graceful, no downtime).
  compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || true
}

# Workers and cleanup: may take minutes while busy workers finish their current job, but the site is
# already serving the new version.
start_workers() {
  # BACKEND_TAG / WEB_TAG stay as start_site chose them.
  export IMAGE_PREFIX=$prefix IMAGE_TAG=$1
  compose up -d --no-build --remove-orphans
}

healthy() {
  # Through Caddy and HTTPS, like a visitor. The first deployment may still be getting its certificate.
  for _ in $(seq 1 36); do
    if curl -fsS --max-time 10 "https://$domain/api/health" >/dev/null 2>&1; then return 0; fi
    sleep 5
  done
  return 1
}

echo "==> Deploying $tag: website and API"
if start_site "$tag" && healthy; then
  echo "$tag" > .deployed_tag
  echo "==> Website and API live; now the workers"
  if ! start_workers "$tag"; then
    echo "!! The workers did not update (the site is fine and keeps serving $tag)" >&2
    exit 1
  fi
  # Keep this version, the previous one (rollbacks) and whatever is running; drop older app images.
  running=$(docker ps --format '{{.Image}}')
  for image in $(docker image ls --format '{{.Repository}}:{{.Tag}}' | grep "^$prefix-" || true); do
    if grep -qxF "$image" <<< "$running"; then continue; fi
    case "$image" in *":$tag" | *":$previous" | *":latest") ;; *) docker image rm "$image" >/dev/null 2>&1 || true ;; esac
  done
  docker image prune -f >/dev/null 2>&1 || true
  echo "==> Live: https://$domain"
  exit 0
fi

echo "!! $tag did not come up healthy" >&2
compose ps >&2 || true
compose logs --tail 40 api web >&2 || true
if [ -n "$previous" ] && [ "$previous" != "$tag" ]; then
  echo "==> Rolling back to $previous" >&2
  start_site "$previous" || true
fi
exit 1
