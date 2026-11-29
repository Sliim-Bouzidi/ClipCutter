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
if [ ! -f .env ]; then
  echo "Missing $root/.env: run deploy/install.sh once on this server, or set the ENV_PROD secret." >&2
  exit 1
fi

compose() { docker compose -f docker-compose.yml -f docker-compose.prod.yml "$@"; }

# The token only lives for this workflow run; log out again at the end whatever happens.
docker login ghcr.io -u "$registry_user" --password-stdin >/dev/null
trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT

domain=$(sed -n 's/^DOMAIN=//p' .env | tail -n 1)
previous=$(cat .deployed_tag 2>/dev/null || true)

start() {
  # Shell values win over .env, so this selects the commit's images.
  export IMAGE_PREFIX=$prefix IMAGE_TAG=$1
  compose pull --quiet api web
  compose up -d --no-build --remove-orphans --wait --wait-timeout 180
  # The Caddyfile was copied over in place; Caddy only reads it on start or reload (graceful, no downtime).
  compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || true
}

healthy() {
  # Through Caddy and HTTPS, like a visitor. The first deployment may still be getting its certificate.
  for _ in $(seq 1 36); do
    if curl -fsS --max-time 10 "https://$domain/api/health" >/dev/null 2>&1; then return 0; fi
    sleep 5
  done
  return 1
}

echo "==> Deploying $tag"
if start "$tag" && healthy; then
  echo "$tag" > .deployed_tag
  # Keep this version and the previous one for rollbacks; drop older app images.
  for image in $(docker image ls --format '{{.Repository}}:{{.Tag}}' | grep "^$prefix-" || true); do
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
  start "$previous" || true
fi
exit 1
