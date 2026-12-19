#!/usr/bin/env bash
# Onyx Core — install/update on a Debian or Ubuntu server.
# Usage:  DOMAIN=onyx.capy-hub.space bash deploy/install.sh
# Re-running it is safe: it updates the app, keeps .env and data/.
set -euo pipefail

DOMAIN="${DOMAIN:-onyx.capy-hub.space}"
PORT="${PORT:-4030}"
APP_DIR="${APP_DIR:-/opt/onyx-core}"
APP_USER="${APP_USER:-onyx}"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

log() { printf '\n\033[1;34m==>\033[0m %s\n' "$*"; }

if [ "$(id -u)" -ne 0 ]; then
  echo "run as root" >&2
  exit 1
fi

log "node"
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v
npm -v

log "system user"
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"

log "app files"
mkdir -p "$APP_DIR"
if command -v rsync >/dev/null 2>&1; then
  rsync -a --delete \
    --exclude .git --exclude node_modules --exclude dist --exclude dist-test \
    --exclude data --exclude '.env' \
    "$SRC_DIR"/ "$APP_DIR"/
else
  tar -C "$SRC_DIR" -cf - \
    --exclude=.git --exclude=node_modules --exclude=dist --exclude=dist-test \
    --exclude=data --exclude=.env . | tar -C "$APP_DIR" -xf -
fi

log "build"
cd "$APP_DIR"
npm ci
npm run build
npm prune --omit=dev

log "env"
mkdir -p "$APP_DIR/data"
if [ ! -f "$APP_DIR/.env" ]; then
  cat > "$APP_DIR/.env" <<ENV
PORT=$PORT
BASE_URL=https://$DOMAIN
SESSION_SECRET=$(openssl rand -hex 32)
DATA_DIR=$APP_DIR/data
ONYX_DEMO=0
DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
DISCORD_TOKEN=
OWNER_IDS=
ENV
  chmod 600 "$APP_DIR/.env"
  echo "wrote $APP_DIR/.env — fill in the Discord values"
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

log "service"
install -m 644 "$APP_DIR/deploy/onyx-core.service" /etc/systemd/system/onyx-core.service
systemctl daemon-reload
systemctl enable onyx-core >/dev/null
systemctl restart onyx-core
sleep 2
systemctl --no-pager --lines=5 status onyx-core || true

log "nginx"
if ! command -v nginx >/dev/null 2>&1; then
  apt-get install -y nginx
fi
sed "s/onyx\.capy-hub\.space/$DOMAIN/g" "$APP_DIR/deploy/nginx-onyx.conf" > "/etc/nginx/sites-available/$DOMAIN.conf"
ln -sf "/etc/nginx/sites-available/$DOMAIN.conf" "/etc/nginx/sites-enabled/$DOMAIN.conf"
nginx -t
systemctl reload nginx

log "certificate"
if [ ! -d "/etc/letsencrypt/live/$DOMAIN" ]; then
  apt-get install -y certbot python3-certbot-nginx
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect
fi

log "check"
curl -fsS -o /dev/null -w "local  %{http_code}\n" "http://127.0.0.1:$PORT/" || true
curl -fsS -o /dev/null -w "public %{http_code}\n" "https://$DOMAIN/" || true
echo
echo "done. logs: journalctl -u onyx-core -f"
