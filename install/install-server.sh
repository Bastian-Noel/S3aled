#!/bin/sh
# Installs or updates S3aled on a Linux server without Docker, as a systemd service.
#   curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install-server.sh | sudo sh -s -- files.example.com
# Program in /opt/s3aled, data in /var/lib/s3aled, settings in /etc/s3aled.env. Put an HTTPS proxy in front: see the guide.
set -eu

REPOSITORY="${S3ALED_REPOSITORY:-Bastian-Noel/S3aled}"
DOMAIN="${1:-}"
PORT="${S3ALED_PORT:-8080}"
NODE_LINE=22

stop() { printf '\n%s\n' "$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || stop "Run this command with sudo."
command -v systemctl >/dev/null 2>&1 || stop "This system does not use systemd. Use Docker instead."
for tool in curl tar sha256sum; do command -v "$tool" >/dev/null 2>&1 || stop "Missing command: $tool"; done
[ -f /etc/s3aled.env ] || printf '%s' "$DOMAIN" | grep -Eq '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$' || stop "Give the address of the site: … | sudo sh -s -- files.example.com"
case "$(uname -m)" in x86_64) cpu=x64 ;; aarch64 | arm64) cpu=arm64 ;; *) stop "Processor not supported: $(uname -m)" ;; esac

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"

echo "Downloading S3aled…"
base="https://github.com/$REPOSITORY/releases/${S3ALED_VERSION:+download/v}${S3ALED_VERSION:-latest/download}"
curl -fsSLO "$base/s3aled.tar.gz"
curl -fsSLO "$base/SHA256SUMS"
grep ' s3aled.tar.gz$' SHA256SUMS | sha256sum -c - >/dev/null || stop "The downloaded file is damaged. Nothing was installed."

echo "Downloading Node.js $NODE_LINE…"
node_base="https://nodejs.org/dist/latest-v$NODE_LINE.x"
curl -fsSL "$node_base/SHASUMS256.txt" -o node-sums
archive=$(sed -n "s/.*  \(node-v[0-9.]*-linux-$cpu\.tar\.gz\)$/\1/p" node-sums)
[ -n "$archive" ] || stop "Node.js was not found for this processor."
curl -fsSLO "$node_base/$archive"
grep " $archive\$" node-sums | sha256sum -c - >/dev/null || stop "The downloaded Node.js is damaged. Nothing was installed."

mkdir new
tar -xzf s3aled.tar.gz -C new
tar -xzf "$archive" -C new --strip-components=2 "${archive%.tar.gz}/bin/node"

id s3aled >/dev/null 2>&1 || useradd --system --home-dir /var/lib/s3aled --shell /usr/sbin/nologin s3aled
first=no
if [ ! -f /etc/s3aled.env ]; then
  first=yes
  umask 077
  cat > /etc/s3aled.env <<SETTINGS
# Settings of S3aled. After a change: systemctl restart s3aled
PUBLIC_URL=https://$DOMAIN
PORT=$PORT
HOST=127.0.0.1
TRUST_PROXY=true
SETTINGS
  umask 022
fi
cat > /etc/systemd/system/s3aled.service <<'UNIT'
[Unit]
Description=S3aled file transfer
After=network-online.target
Wants=network-online.target

[Service]
User=s3aled
WorkingDirectory=/opt/s3aled
Environment=NODE_ENV=production DATA_DIR=/var/lib/s3aled WEB_ROOT=/opt/s3aled/web LOG_LEVEL=info
EnvironmentFile=/etc/s3aled.env
ExecStart=/opt/s3aled/node /opt/s3aled/server.mjs
Restart=on-failure
RestartSec=3
StateDirectory=s3aled
StateDirectoryMode=0750
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT

# Another program on this port would answer in place of S3aled, and look like a success.
port=$(sed -n 's/^PORT=//p' /etc/s3aled.env)
port="${port:-8080}"
systemctl daemon-reload
systemctl stop s3aled 2>/dev/null || true
busy=0
curl -s -o /dev/null --max-time 5 "http://127.0.0.1:$port/" || busy=$?
if [ "$busy" != 7 ]; then
  [ "$first" = no ] || rm /etc/s3aled.env
  [ ! -d /opt/s3aled ] || systemctl start s3aled || true
  stop "Another program already uses port $port. Choose a free one: S3ALED_PORT=8081 before « sh », or PORT= in /etc/s3aled.env if S3aled is already installed."
fi

# The previous version stays beside the new one until it answers.
rm -rf /opt/s3aled.previous
[ ! -d /opt/s3aled ] || mv /opt/s3aled /opt/s3aled.previous
mv new /opt/s3aled
chown -R root:root /opt/s3aled
chmod -R a+rX /opt/s3aled
since=$(date '+%Y-%m-%d %H:%M:%S')
systemctl enable --quiet s3aled
systemctl restart s3aled

tries=0
until curl -fs "http://127.0.0.1:$port/health" >/dev/null; do
  tries=$((tries + 1))
  [ "$tries" -lt 30 ] || stop "S3aled does not answer. Look at: journalctl -u s3aled
The previous version, if there was one, is in /opt/s3aled.previous"
  sleep 1
done

url=$(sed -n 's/^PUBLIC_URL=//p' /etc/s3aled.env)
code=$(journalctl -u s3aled --since "$since" -o cat 2>/dev/null | sed -n 's/.*Installation code: \([A-Z0-9-]*\).*/\1/p' | tail -n 1)
echo
echo "S3aled $(cat /opt/s3aled/VERSION) runs on http://127.0.0.1:$port. Your HTTPS proxy must send $url there."
if [ -n "$code" ] && curl -fs "http://127.0.0.1:$port/v2/public/config" | grep -q '"bootstrapRequired":true'; then echo "Then create the first account: $url/admin#code=$code"; fi
