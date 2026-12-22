@echo off
setlocal EnableExtensions
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo [S3aled] Node.js 22 or newer is required.
  exit /b 1
)

where pnpm >nul 2>&1
if errorlevel 1 (
  echo [S3aled] pnpm is required. Run "corepack enable" and retry.
  exit /b 1
)

where docker >nul 2>&1
if errorlevel 1 (
  echo [S3aled] Docker Desktop is required.
  exit /b 1
)

if not exist "node_modules\" (
  echo [S3aled] Installing dependencies...
  call pnpm install --frozen-lockfile
  if errorlevel 1 exit /b 1
)

echo [S3aled] Preparing the local environment...
if not exist ".env" (
  call pnpm run setup:local
  if errorlevel 1 exit /b 1
)

docker info >nul 2>&1
if errorlevel 1 (
  echo [S3aled] Docker Desktop is installed but is not running.
  exit /b 1
)

echo [S3aled] Starting local MinIO...
docker compose -f infra\docker-compose.yml up -d minio minio-init
if errorlevel 1 exit /b 1

echo [S3aled] Web: http://localhost:5173
echo [S3aled] API: http://localhost:3000
echo [S3aled] MinIO: http://localhost:9001
echo Press Ctrl+C to stop the application processes.

call pnpm dev
exit /b %errorlevel%
