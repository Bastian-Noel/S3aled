#!/usr/bin/env sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$SCRIPT_DIR"

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    printf '%s\n' "Missing required command: $1. $2" >&2
    exit 1
  fi
}

require_command node "Install Node.js 22 or newer."
require_command pnpm "Run 'corepack enable' and retry."
require_command docker "Install Docker Engine with the Compose plugin."

printf '%s\n' '[S3aled] Preparing the local environment...'
if [ ! -f .env ]; then
  pnpm setup:local
fi

if [ ! -d node_modules ]; then
  printf '%s\n' '[S3aled] Installing dependencies...'
  pnpm install --frozen-lockfile
fi

if ! docker info >/dev/null 2>&1; then
  printf '%s\n' 'Docker is installed but the daemon is not running. Start it and retry.' >&2
  exit 1
fi

printf '%s\n' '[S3aled] Starting local MinIO...'
docker compose -f infra/docker-compose.yml up -d minio minio-init

printf '%s\n' \
  '[S3aled] Web: http://localhost:5173' \
  '[S3aled] API: http://localhost:3000' \
  '[S3aled] MinIO: http://localhost:9001' \
  'Press Ctrl+C to stop the application processes.'

exec pnpm dev
