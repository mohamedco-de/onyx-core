#!/usr/bin/env bash
# One command, no Docker: downloads Lavalink 4.3.0, checks Java 21, and runs it
# under systemd as its own user. Safe to re-run.
set -euo pipefail

DIR="${LAVALINK_DIR:-/opt/onyx-lavalink}"
PORT="${LAVALINK_PORT:-2333}"
PASSWORD="${LAVALINK_PASSWORD:-youshallnotpass}"
VERSION="4.3.0"
JAR="Lavalink.jar"
URL="https://github.com/lavalink-devs/Lavalink/releases/download/${VERSION}/Lavalink.jar"

need_root() {
  if [ "$(id -u)" -ne 0 ]; then
    echo "Run this with sudo: sudo bash deploy/lavalink/install.sh" >&2
    exit 1
  fi
}

need_java() {
  if ! command -v java >/dev/null 2>&1; then
    echo "Java 21 is required. Install it first: apt install -y openjdk-21-jre-headless" >&2
    exit 1
  fi
  local major
  major="$(java -version 2>&1 | head -1 | sed -E 's/.*version "([0-9]+).*/\1/')"
  if [ "${major:-0}" -lt 17 ]; then
    echo "Java ${major} found, Lavalink 4 needs 17 or newer (21 recommended)." >&2
    exit 1
  fi
}

need_root
need_java

id -u onyxlava >/dev/null 2>&1 || useradd --system --home "${DIR}" --shell /usr/sbin/nologin onyxlava
mkdir -p "${DIR}/plugins" "${DIR}/logs"

if [ ! -f "${DIR}/${JAR}" ]; then
  echo "Downloading Lavalink ${VERSION}..."
  curl -fsSL "${URL}" -o "${DIR}/${JAR}"
fi

if [ ! -f "${DIR}/application.yml" ]; then
  if [ -f "$(dirname "$0")/application.yml" ]; then
    cp "$(dirname "$0")/application.yml" "${DIR}/application.yml"
  else
    echo "application.yml missing next to this script." >&2
    exit 1
  fi
fi

sed -i "s/^  port: .*/  port: ${PORT}/" "${DIR}/application.yml"
sed -i "s/^    password: .*/    password: \"${PASSWORD}\"/" "${DIR}/application.yml"

chown -R onyxlava:onyxlava "${DIR}"

cat > /etc/systemd/system/onyx-lavalink.service <<UNIT
[Unit]
Description=Onyx Lavalink
After=network-online.target

[Service]
Type=simple
User=onyxlava
WorkingDirectory=${DIR}
ExecStart=/usr/bin/java -Xmx1G -jar ${DIR}/${JAR}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now onyx-lavalink.service

sleep 6
if curl -fsS -H "Authorization: ${PASSWORD}" "http://127.0.0.1:${PORT}/v4/info" >/dev/null; then
  echo "Lavalink ${VERSION} is up on 127.0.0.1:${PORT}."
  echo "Put this in the bot's .env:"
  echo "  LAVALINK_NODES=local|127.0.0.1:${PORT}|${PASSWORD}|false"
else
  echo "Lavalink did not answer yet. Check: journalctl -u onyx-lavalink -n 60" >&2
fi
