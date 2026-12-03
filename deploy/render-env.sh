#!/usr/bin/env bash
# Runs ON THE SERVER, from deploy.sh. Writes /opt/clipcutter/.env from:
#   deploy/prod.env  the settings (in git)
#   Key Vault        the secrets, read with this VM's managed identity: Azure's metadata endpoint hands
#                    the VM a short-lived token, so no password or key is stored anywhere to get them.
# Fails without touching .env if anything is missing, so a broken vault never half-configures the site.
set -euo pipefail

root=/opt/clipcutter
cd "$root"

vault=$(sed -n 's/^KEY_VAULT_NAME=//p' deploy/prod.env | tail -n 1)
if [ -z "$vault" ]; then
  echo "KEY_VAULT_NAME is not set in deploy/prod.env" >&2
  exit 1
fi

token=$(curl -fsS --max-time 10 -H Metadata:true \
  "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fvault.azure.net" |
  jq -er .access_token)

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
chmod 700 "$work"

# fetch NAME FILE: the secret's value into FILE (empty if the secret does not exist); fails on any other error.
fetch() {
  local code
  code=$(curl -sS --max-time 15 -o "$work/response" -w '%{http_code}' \
    -H "Authorization: Bearer $token" "https://$vault.vault.azure.net/secrets/$1?api-version=7.4")
  case $code in
    200) jq -j .value "$work/response" > "$2" ;;
    404) : > "$2" ;;
    *)
      echo "Key Vault $vault: reading $1 failed (HTTP $code)" >&2
      return 1
      ;;
  esac
}

value() { cat "$work/$1"; }

for name in secret-key contact-email acme-email ytdlp-proxy turnstile-secret-key ytdlp-cookies sentry-dsn; do
  fetch "$name" "$work/$name"
done
for name in secret-key contact-email acme-email; do
  if [ ! -s "$work/$name" ]; then
    echo "Key Vault $vault: the required secret $name is missing or empty" >&2
    exit 1
  fi
done

cookies_file=
if [ -s "$work/ytdlp-cookies" ]; then
  mkdir -p secrets
  # Replaced only when the content changed: the app reseeds its cookie jar from this file when it changes.
  if ! cmp -s "$work/ytdlp-cookies" secrets/cookies.txt; then
    install -m 644 "$work/ytdlp-cookies" secrets/cookies.txt
    echo "==> YouTube cookies updated from Key Vault"
  fi
  cookies_file=/secrets/cookies.txt
fi

umask 077
{
  echo "# Written by deploy/render-env.sh on every deploy. Do not edit here: settings are in deploy/prod.env,"
  echo "# secrets in Key Vault $vault."
  grep -v '^KEY_VAULT_NAME=' deploy/prod.env
  echo
  echo "# ---------- From Key Vault ----------"
  echo "SECRET_KEY=$(value secret-key)"
  echo "CONTACT_EMAIL=$(value contact-email)"
  echo "ACME_EMAIL=$(value acme-email)"
  echo "YTDLP_PROXY=$(value ytdlp-proxy)"
  echo "TURNSTILE_SECRET_KEY=$(value turnstile-secret-key)"
  echo "YTDLP_COOKIES_FILE=$cookies_file"
  echo "SENTRY_DSN=$(value sentry-dsn)"  # optional: error reports are off while it is empty
} > "$work/env"
mv "$work/env" .env
echo "==> .env written: settings from deploy/prod.env, secrets from Key Vault $vault"
