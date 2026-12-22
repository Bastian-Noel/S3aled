#!/bin/sh
# Starts S3aled on this computer. Ctrl+C stops it.
cd "$(dirname "$0")" || exit 1
NODE=node
[ -x ./node ] && NODE=./node
if ! "$NODE" --version >/dev/null 2>&1; then
  echo "S3aled needs Node.js 22.13 or newer: https://nodejs.org" >&2
  exit 1
fi
exec "$NODE" start.mjs
