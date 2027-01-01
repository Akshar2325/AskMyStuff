#!/usr/bin/env bash
# Prepares a new Ubuntu or Debian server and starts Caddy. Run it in this folder, as often as you like:
#   sudo ./setup.sh
set -euo pipefail
cd "$(dirname "$0")"

[ "$(id -u)" = 0 ] || { echo "Run it with sudo."; exit 1; }
[ -f .env ] || { echo "First copy .env.example to .env and fill it in."; exit 1; }
if grep -qE '^(API_URL|SHARE_ORIGIN|ACME_EMAIL)=(.*example\.com)?[[:space:]]*$' .env; then
  echo "Fill in every line of .env first."; exit 1
fi

if ! command -v docker >/dev/null; then
  echo "Installing Docker"
  apt-get update -q
  apt-get install -yq docker.io docker-compose-v2 ||
    { apt-get install -yq curl && curl -fsSL https://get.docker.com | sh; }
fi
systemctl enable --now docker

# A little room on the disk, for servers with 512 MB. Skipped where there is some already.
if [ -z "$(swapon --show --noheadings)" ] && [ "$(free -m | awk '/^Mem:/{print $2}')" -lt 1000 ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap -q /swapfile && swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Only where the firewall of the server is on. The one of the provider is set on its website.
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 80/tcp; ufw allow 443/tcp; ufw allow 443/udp
fi

docker compose pull -q
docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile >/dev/null
docker compose up -d --wait
echo "Caddy runs. Now do step 5 in README.md."
