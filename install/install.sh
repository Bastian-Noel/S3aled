#!/bin/sh
# Installs or updates S3aled with Docker, on Linux, macOS or a NAS.
#   curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
# Without questions: S3ALED_MODE=local|domain|tunnel|proxy, and S3ALED_DOMAIN, TUNNEL_TOKEN, S3ALED_DIR, S3ALED_PORT if needed.
set -eu

SOURCE="${S3ALED_SOURCE:-https://raw.githubusercontent.com/Bastian-Noel/S3aled/main}"
DIR="${S3ALED_DIR:-$HOME/s3aled}"
PORT="${S3ALED_PORT:-8080}"

say() { printf '%s\n' "$*"; }
stop() { printf '\n%s\n' "$*" >&2; exit 1; }
# Piped into sh, the script itself is the standard input: answers come from the terminal.
ask() {
  if ! { [ -r /dev/tty ] && ( : < /dev/tty ) 2>/dev/null; }; then stop "No terminal to answer on. Give S3ALED_MODE instead: see the top of this script."; fi
  printf '%s ' "$1" > /dev/tty
  IFS= read -r answer < /dev/tty
}

command -v docker >/dev/null 2>&1 || stop "Docker is missing.
  Windows, macOS: https://www.docker.com/products/docker-desktop
  Linux:          https://docs.docker.com/engine/install
Install it, then run this command again."
docker compose version >/dev/null 2>&1 || stop "Docker is too old: its « compose » command is missing. Update Docker, then run this command again."
docker info >/dev/null 2>&1 || stop "Docker is installed but does not answer. Start it, or run this command with sudo, then try again."

mkdir -p "$DIR"
cd "$DIR"
case "$SOURCE" in
  http*) curl -fsSL "$SOURCE/compose.yml" -o compose.yml.new ;;
  *) cp "$SOURCE/compose.yml" compose.yml.new ;;
esac
mv compose.yml.new compose.yml

if [ -f .env ]; then
  say "Existing installation in $DIR: settings kept, updating."
else
  mode="${S3ALED_MODE:-}"
  if [ -z "$mode" ]; then
    say ""
    say "Where will S3aled be used?"
    say "  1) On this computer only, to try it"
    say "  2) On the internet, with my own domain name (this server answers on ports 80 and 443)"
    say "  3) On the internet, through a Cloudflare Tunnel (home connection, no port to open)"
    say "  4) Behind a web server or proxy I already have"
    ask "Your choice [1]:"
    case "$answer" in 2) mode=domain ;; 3) mode=tunnel ;; 4) mode=proxy ;; *) mode=local ;; esac
  fi
  domain="${S3ALED_DOMAIN:-}"
  if [ "$mode" != local ] && [ -z "$domain" ]; then
    ask "Address of the site, for example files.example.com:"
    domain="$answer"
  fi
  domain=$(printf '%s' "$domain" | sed 's|^[a-z]*://||; s|/.*$||' | tr -d ' ')
  if [ "$mode" != local ]; then
    printf '%s' "$domain" | grep -Eq '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$' || stop "« $domain » is not a domain name. Nothing was started."
  fi
  token="${TUNNEL_TOKEN:-}"
  if [ "$mode" = tunnel ] && [ -z "$token" ]; then
    say "In Cloudflare: Zero Trust, Networks, Tunnels. Create a tunnel whose service is http://s3aled:8080, then copy its token."
    ask "Tunnel token:"
    token="$answer"
  fi
  umask 077
  {
    say "# Settings of S3aled. After a change: docker compose up -d"
    say "S3ALED_PORT=$PORT"
    case "$mode" in
      local) say "PUBLIC_URL=http://localhost:$PORT" ;;
      domain) say "PUBLIC_URL=https://$domain"; say "COMPOSE_PROFILES=https"; say "S3ALED_DOMAIN=$domain" ;;
      tunnel) say "PUBLIC_URL=https://$domain"; say "COMPOSE_PROFILES=tunnel"; say "TUNNEL_TOKEN=$token" ;;
      proxy) say "PUBLIC_URL=https://$domain" ;;
      *) stop "Unknown S3ALED_MODE: $mode" ;;
    esac
  } > .env.new
  mv .env.new .env
fi

docker compose pull || stop "The image could not be downloaded. Check the internet connection. If the message above says « denied », an old sign-in to GitHub is saved in Docker: run docker logout ghcr.io. Then run this command again."
docker compose up -d || stop "Docker could not start S3aled. If the port is already used, write another one in $DIR/.env, in S3ALED_PORT and in PUBLIC_URL, then run this command again."

say "Starting…"
tries=0
until [ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q s3aled)" 2>/dev/null)" = healthy ]; do
  tries=$((tries + 1))
  [ "$tries" -lt 60 ] || stop "S3aled does not answer yet. Look at: cd $DIR && docker compose logs s3aled"
  sleep 2
done

url=$(sed -n 's/^PUBLIC_URL=//p' .env)
code=$(docker compose logs --no-log-prefix s3aled 2>/dev/null | sed -n 's/.*Installation code: \([A-Z0-9-]*\).*/\1/p' | tail -n 1)
# Not only the first time: an installation interrupted before the first account still needs its code.
# Without /dev/null, exec would swallow the rest of this script when it is piped into sh.
if docker compose exec -T s3aled wget -qO- http://127.0.0.1:8080/v2/public/config < /dev/null | grep -q '"bootstrapRequired":true'; then new=yes; else new=no; fi
say ""
say "S3aled is ready."
if [ "$new" = yes ] && [ -n "$code" ]; then
  say "  Create the first account: $url/admin#code=$code"
else
  say "  $url"
fi
if [ -n "$(docker compose ps -q --status restarting)" ]; then
  say ""
  say "  But one part keeps stopping, most often a wrong tunnel token. Look at: cd $DIR && docker compose logs --tail 20"
fi
say "  Folder: $DIR"
say "  Update: run this command again"
