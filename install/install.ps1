# Installs or updates S3aled with Docker Desktop, on Windows.
#   irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
# In a function: closing the window by mistake is impossible, and a half-downloaded script does nothing.
function Install-S3aled {
  $ErrorActionPreference = 'Stop'
  $source = if ($env:S3ALED_SOURCE) { $env:S3ALED_SOURCE } else { 'https://raw.githubusercontent.com/Bastian-Noel/S3aled/main' }
  $folder = if ($env:S3ALED_DIR) { $env:S3ALED_DIR } else { Join-Path $HOME 's3aled' }
  $port = if ($env:S3ALED_PORT) { $env:S3ALED_PORT } else { '8080' }

  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Host "`nDocker Desktop is missing. Install it, open it once, then run this command again:`n  https://www.docker.com/products/docker-desktop`n" -ForegroundColor Yellow
    return
  }
  # Through cmd: Windows PowerShell 5.1 would stop on what docker writes to its error output.
  cmd /c 'docker info >nul 2>&1'
  if ($LASTEXITCODE -ne 0) {
    Write-Host "`nDocker Desktop is not started. Open it, wait until it says it is running, then run this command again.`n" -ForegroundColor Yellow
    return
  }

  New-Item -ItemType Directory -Force $folder | Out-Null
  Push-Location $folder
  try {
    if ($source -like 'http*') { Invoke-WebRequest "$source/compose.yml" -OutFile compose.yml -UseBasicParsing } else { Copy-Item "$source/compose.yml" compose.yml }
    if (Test-Path .env) {
      Write-Host "Existing installation in ${folder}: settings kept, updating."
    } else {
      $mode = $env:S3ALED_MODE
      if (-not $mode) {
        Write-Host "`nWhere will S3aled be used?"
        Write-Host '  1) On this computer only, to try it'
        Write-Host '  2) On the internet, with my own domain name (this computer answers on ports 80 and 443)'
        Write-Host '  3) On the internet, through a Cloudflare Tunnel (home connection, no port to open)'
        Write-Host '  4) Behind a web server or proxy I already have'
        $mode = switch (Read-Host 'Your choice [1]') { '2' { 'domain' } '3' { 'tunnel' } '4' { 'proxy' } default { 'local' } }
      }
      $domain = $env:S3ALED_DOMAIN
      if ($mode -ne 'local') {
        if (-not $domain) { $domain = Read-Host 'Address of the site, for example files.example.com' }
        $domain = ($domain -replace '^\w+://', '' -replace '/.*$', '').Trim()
        if ($domain -notmatch '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$') { Write-Host "`"$domain`" is not a domain name. Nothing was started." -ForegroundColor Yellow; return }
      }
      $token = $env:TUNNEL_TOKEN
      if ($mode -eq 'tunnel' -and -not $token) {
        Write-Host 'In Cloudflare: Zero Trust, Networks, Tunnels. Create a tunnel whose service is http://s3aled:8080, then copy its token.'
        $token = Read-Host 'Tunnel token'
      }
      $lines = @('# Settings of S3aled. After a change: docker compose up -d', "S3ALED_PORT=$port")
      $lines += switch ($mode) {
        'local' { "PUBLIC_URL=http://localhost:$port" }
        'domain' { "PUBLIC_URL=https://$domain", 'COMPOSE_PROFILES=https', "S3ALED_DOMAIN=$domain" }
        'tunnel' { "PUBLIC_URL=https://$domain", 'COMPOSE_PROFILES=tunnel', "TUNNEL_TOKEN=$token" }
        'proxy' { "PUBLIC_URL=https://$domain" }
        default { throw "Unknown S3ALED_MODE: $mode" }
      }
      # Without a byte-order mark, which Docker would read as part of the first name.
      [IO.File]::WriteAllLines((Join-Path $folder '.env'), $lines)
    }

    docker compose pull
    if ($LASTEXITCODE -ne 0) { throw 'The image could not be downloaded. Check the internet connection. If the message above says denied, an old sign-in to GitHub is saved in Docker: run docker logout ghcr.io, then this command again.' }
    docker compose up -d
    if ($LASTEXITCODE -ne 0) { throw "Docker could not start S3aled. If the port is already used, write another one in $folder\.env, in S3ALED_PORT and in PUBLIC_URL, then run this command again." }

    Write-Host 'Starting...'
    for ($try = 0; (docker inspect -f '{{.State.Health.Status}}' (docker compose ps -q s3aled)) -ne 'healthy'; $try++) {
      if ($try -ge 60) { throw "S3aled does not answer yet. In ${folder}, look at: docker compose logs s3aled" }
      Start-Sleep 2
    }
    $url = ((Get-Content .env) -match '^PUBLIC_URL=') -replace '^PUBLIC_URL=', ''
    $found = docker compose logs --no-log-prefix s3aled | Select-String 'Installation code: ([A-Z0-9-]+)' | Select-Object -Last 1
    # Not only the first time: an installation interrupted before the first account still needs its code.
    $new = (docker compose exec -T s3aled wget -qO- http://127.0.0.1:8080/v2/public/config) -match '"bootstrapRequired":true'
    $open = if ($new -and $found) { "$url/admin#code=$($found.Matches[0].Groups[1].Value)" } else { "$url" }
    Write-Host "`nS3aled is ready: $open" -ForegroundColor Green
    if (docker compose ps -q --status restarting) {
      Write-Host "  But one part keeps stopping, most often a wrong tunnel token. In ${folder}, look at: docker compose logs --tail 20" -ForegroundColor Yellow
    }
    Write-Host "  Folder: $folder`n  Update: run this command again`n"
    if (-not $env:S3ALED_MODE) { Start-Process $open }
  } catch {
    Write-Host "`n$_`n" -ForegroundColor Red
  } finally { Pop-Location }
}
Install-S3aled
