#!/usr/bin/env bash
# One-command install of Clip Cutter on a fresh Ubuntu server (made for Oracle Cloud Always Free,
# Ubuntu 22.04/24.04, ARM or x86). Run as a user with sudo:
#
#   curl -fsSL https://raw.githubusercontent.com/Sliim-Bouzidi/ClipCutter/main/deploy/install.sh | bash -s -- you@example.com [your-domain]
#
# Without a domain it uses <your-ip>.sslip.io, which points at your server and gets a real HTTPS certificate.
# Re-running it updates the code and restarts (your .env is kept).
set -euo pipefail

EMAIL="${1:-}"
DOMAIN="${2:-}"
REPO="https://github.com/Sliim-Bouzidi/ClipCutter.git"
DIR="/opt/clipcutter"

if [ -z "$EMAIL" ]; then
  echo "Usage: install.sh <your-email> [your-domain]   (the email is for HTTPS certificates and the takedown contact)"
  exit 1
fi

echo "==> Installing Docker (if missing)"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
fi
sudo systemctl enable --now docker >/dev/null 2>&1 || true
# So this user (and the CD pipeline, which logs in as it) can run docker without sudo.
sudo usermod -aG docker "$(id -un)" || true
command -v git >/dev/null 2>&1 || { sudo apt-get update -qq && sudo apt-get install -y -qq git; }

echo "==> Network tuning for video playback"
# BBR keeps one download fast on a long or lossy route (cubic backs off on every lost packet), and with
# slow start after idle off, a player resuming its download doesn't restart from a crawl. The UDP buffers
# are the size Caddy's HTTP/3 (quic-go) asks for; Ubuntu's cloud image caps them at 1 MB.
echo tcp_bbr | sudo tee /etc/modules-load.d/clipcutter-bbr.conf >/dev/null
sudo modprobe tcp_bbr 2>/dev/null || true
sudo tee /etc/sysctl.d/90-clipcutter-bbr.conf >/dev/null <<'SYSCTL'
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
net.ipv4.tcp_slow_start_after_idle = 0
net.core.rmem_max = 7500000
net.core.wmem_max = 7500000
SYSCTL
sudo sysctl -q -p /etc/sysctl.d/90-clipcutter-bbr.conf || true

echo "==> Opening ports 80 and 443 in the server firewall"
# Oracle's Ubuntu images ship iptables rules that reject everything except SSH.
if command -v iptables >/dev/null 2>&1; then
  for rule in "-p tcp --dport 80" "-p tcp --dport 443" "-p udp --dport 443"; do
    # shellcheck disable=SC2086
    sudo iptables -C INPUT $rule -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 $rule -j ACCEPT
  done
  if command -v netfilter-persistent >/dev/null 2>&1; then sudo netfilter-persistent save >/dev/null 2>&1 || true; fi
fi
if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q "Status: active"; then
  sudo ufw allow 80/tcp >/dev/null; sudo ufw allow 443 >/dev/null
fi

echo "==> Getting the code into $DIR"
if [ -d "$DIR/.git" ]; then
  # Reset, not pull: the CD pipeline copies release files over the checkout. .env is git-ignored and kept.
  sudo git -C "$DIR" fetch --depth 1 origin main
  sudo git -C "$DIR" reset --hard FETCH_HEAD
else
  sudo git clone --depth 1 "$REPO" "$DIR"
fi
sudo chown -R "$(id -u):$(id -g)" "$DIR"
cd "$DIR"

if [ -z "$DOMAIN" ]; then
  IP="$(curl -fsS https://api.ipify.org || curl -fsS https://ifconfig.me)"
  DOMAIN="$(echo "$IP" | tr . -).sslip.io"
fi

if [ ! -f .env ]; then
  echo "==> Writing .env (new random SECRET_KEY)"
  cp .env.example .env
  SECRET="$(head -c 48 /dev/urandom | base64 | tr -d '/+=\n' | head -c 64)"
  sed -i "s|^SECRET_KEY=.*|SECRET_KEY=$SECRET|" .env
fi
sed -i "s|^DOMAIN=.*|DOMAIN=$DOMAIN|; s|^ACME_EMAIL=.*|ACME_EMAIL=$EMAIL|; s|^CONTACT_EMAIL=.*|CONTACT_EMAIL=$EMAIL|" .env

compose() { sudo docker compose -f docker-compose.yml -f docker-compose.prod.yml "$@"; }
# Prefer the images the CD pipeline publishes (fast); build here only if they can't be pulled
# (pipeline not run yet, or the packages are still private on ghcr.io).
if IMAGE_PREFIX=ghcr.io/sliim-bouzidi/clipcutter IMAGE_TAG=latest compose pull --quiet api web 2>/dev/null; then
  echo "==> Starting the published images"
  sed -i '/^IMAGE_PREFIX=\|^IMAGE_TAG=/d' .env
  printf 'IMAGE_PREFIX=ghcr.io/sliim-bouzidi/clipcutter\nIMAGE_TAG=latest\n' >> .env
  compose up -d --no-build
else
  echo "==> Building and starting (first build takes 5-10 minutes)"
  compose up -d --build
fi

echo
echo "Clip Cutter is starting at:  https://$DOMAIN"
echo "(The HTTPS certificate is issued on the first visit; give it a minute.)"
echo "Logs:    cd $DIR && sudo docker compose logs -f"
echo "Update:  run this same command again."
