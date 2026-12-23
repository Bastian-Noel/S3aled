# Install S3aled

![Pick the machine you have](../assets/en/install.svg)

You need about ten minutes, and to be able to copy a command. Find your situation:

| You have | Follow | Others can reach it |
| --- | --- | --- |
| A computer, to try it | [On your computer](#on-your-computer) | No |
| Windows, and no wish to install Docker | [Windows, without Docker](#windows-without-docker) | No |
| A rented server and a domain name | [On a server, with your domain](#on-a-server-with-your-domain) | Yes |
| A machine at home, and a domain name | [At home, through Cloudflare Tunnel](#at-home-through-cloudflare-tunnel) | Yes |
| Docker, and you prefer to set it up yourself | [Docker Compose, without the installer](#docker-compose-without-the-installer) | As you choose |
| A Synology, QNAP or other NAS | [On a NAS](#on-a-nas) | As you choose |
| A web server or proxy already running | [Behind your own proxy](#behind-your-own-proxy) | Yes |
| A Linux server without Docker | [Linux, without Docker](#linux-without-docker) | Yes |

> [!NOTE]
> These methods were tried on Windows 11, Ubuntu 24.04 and Fedora 45, but not yet on macOS or a real NAS: tell us [what went wrong](https://github.com/Bastian-Noel/S3aled/issues).

> [!NOTE]
> Anywhere but on your own computer, the site needs an address in `https://`. Without it, browsers refuse to encrypt files. The methods below take care of it, or say who does.

## On your computer

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop) and open it once.
2. Run the command for your system.

   **Windows**, in PowerShell:
   ```powershell
   irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
   ```
   **macOS or Linux**, in a terminal:
   ```sh
   curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
   ```
3. Answer **1**, « On this computer only ».
4. Open the link shown at the end: it creates the first account. Then see [First steps](#first-steps).

Everything is in the `s3aled` folder of your home folder. To update, run the same command again.

## Windows, without Docker

1. Download `s3aled-windows.zip` from the [latest version](https://github.com/Bastian-Noel/S3aled/releases/latest).
2. Right-click it, **Extract all**.
3. In the folder, open `start.cmd`. A window stays open while S3aled runs.
4. Copy the link that window shows into your browser: it creates the first account.

Close the window to stop. Your files are in the `data` folder, beside `start.cmd`. On macOS or Linux, take `s3aled.tar.gz` instead, install [Node.js 22.13 or newer](https://nodejs.org), and run `./start.sh`.

## On a server, with your domain

For a rented server (VPS) with Ubuntu, Debian or another Linux.

1. **The domain.** Where you manage it, add a record of type `A`: name `files`, value: the IP address of the server. You get `files.example.com`.
2. **The ports.** Open 80 and 443 in the firewall of your host, if it has one.
3. **Docker.** Connect to the server, then:
   ```sh
   curl -fsSL https://get.docker.com | sh
   ```
4. **S3aled:**
   ```sh
   curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
   ```
5. Answer **2**, then give `files.example.com`.

The certificate for `https://` is obtained and renewed for you. If the page does not open at once, wait a minute: the domain may still be spreading.

<details>
<summary><b>The same without questions, for a script</b></summary>

```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh \
  | S3ALED_MODE=domain S3ALED_DOMAIN=files.example.com sh
```

`S3ALED_MODE` is `local`, `domain`, `tunnel` or `proxy`. `S3ALED_DIR` changes the folder, `S3ALED_PORT` the port.
</details>

## At home, through Cloudflare Tunnel

No port to open on your router, and your home address stays private. You need a free Cloudflare account that manages your domain.

1. In Cloudflare: **Zero Trust**, **Networks**, **Tunnels**, create a tunnel.
2. Give it a public name, for example `files.example.com`, and the service `http://s3aled:8080`.
3. Copy the token it shows: the long text after `--token`.
4. Run the command of [On your computer](#on-your-computer), answer **3**, give the address, then the token.

> [!WARNING]
> Cloudflare limits the size of a request on its free plan. Files kept in **S3 or R2** do not go through the tunnel, so they are not concerned. If you keep files on the disk of this machine, prefer a storage in R2 for large ones.

## Docker Compose, without the installer

The installer only writes two files and starts Docker. You can do it yourself.

1. Make a folder and take the file [`compose.yml`](../../compose.yml). There is nothing to edit in it.
   ```sh
   mkdir s3aled && cd s3aled
   curl -fsSLO https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/compose.yml
   ```
2. Beside it, make a file named `.env` with the lines for your situation:

   | Situation | `.env` |
   | --- | --- |
   | This computer only | No file to make |
   | A server and a domain, `https://` included | `PUBLIC_URL=https://files.example.com`<br>`COMPOSE_PROFILES=https`<br>`S3ALED_DOMAIN=files.example.com` |
   | A Cloudflare tunnel | `PUBLIC_URL=https://files.example.com`<br>`COMPOSE_PROFILES=tunnel`<br>`TUNNEL_TOKEN=…` |
   | Your own proxy | `PUBLIC_URL=https://files.example.com` |
3. Start. The last command shows the link for the first account.
   ```sh
   docker compose up -d
   docker compose logs s3aled
   ```

To update: `docker compose pull`, then `docker compose up -d`. The other possible lines of `.env` (e-mail, PostgreSQL, disk…) are in [Settings](settings.md).

<details>
<summary><b>A single file to paste, for Portainer or a server</b></summary>

With a domain and its certificate. Replace both `files.example.com`. The domain must already lead to the server, with ports 80 and 443 open.

```yaml
services:
  s3aled:
    image: ghcr.io/bastian-noel/s3aled:latest
    restart: unless-stopped
    environment:
      PUBLIC_URL: https://files.example.com
      TRUST_PROXY: "true"
    volumes:
      - data:/data

  https:
    image: caddy:2-alpine
    restart: unless-stopped
    command: caddy reverse-proxy --from files.example.com --to s3aled:8080
    ports:
      - "80:80"
      - "443:443"
      - "443:443/udp"
    volumes:
      - certificates:/data
    depends_on:
      - s3aled

volumes:
  data:
  certificates:
```
</details>

<details>
<summary><b>The image alone, without Compose</b></summary>

It keeps everything in `/data` and listens on port 8080:

```sh
docker run -d --name s3aled --restart unless-stopped \
  -p 127.0.0.1:8080:8080 -v s3aled-data:/data \
  -e PUBLIC_URL=http://localhost:8080 \
  ghcr.io/bastian-noel/s3aled:latest
docker logs s3aled
```

To open it to others, put it behind a proxy with `https://`, write that address in `PUBLIC_URL` and add `-e TRUST_PROXY=true`.
</details>

## On a NAS

Works where the NAS runs Docker: *Container Manager* on Synology, *Container Station* on QNAP, or Portainer.

1. Create a folder for S3aled, for example `docker/s3aled`, and a `data` folder inside.
2. Create a project named `s3aled` in that folder, with the content of [`compose.yml`](../../compose.yml).
3. Beside it, create a file named `.env`:
   ```ini
   PUBLIC_URL=https://files.example.com
   S3ALED_BIND=0.0.0.0
   S3ALED_PORT=8080
   S3ALED_DATA=./data
   ```
4. Give the `data` folder to user `1000`, which runs S3aled: `sudo chown -R 1000:1000 data`.
5. Start the project. The [installation code](#find-the-installation-code) is in the log of the container.
6. For `https://`, use the reverse proxy of the NAS: from `https://files.example.com` to `http://localhost:8080`. On Synology: **Control Panel**, **Login Portal**, **Advanced**.

## Behind your own proxy

Run the installer and answer **4**. S3aled then listens on `127.0.0.1:8080`, and your proxy does the rest. It must send `X-Forwarded-For`, and let large requests through if you keep files on the server's disk.

<details open>
<summary><b>Caddy</b></summary>

```caddy
files.example.com {
    reverse_proxy 127.0.0.1:8080
}
```
</details>

<details>
<summary><b>nginx</b></summary>

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name files.example.com;
    # ssl_certificate …; ssl_certificate_key …;

    client_max_body_size 0;
    proxy_request_buffering off;
    proxy_buffering off;
    proxy_read_timeout 1h;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
</details>

<details>
<summary><b>Traefik, by labels</b></summary>

In a file named `compose.override.yml` beside `compose.yml`:

```yaml
services:
  s3aled:
    networks: [default, traefik]
    labels:
      - traefik.enable=true
      - traefik.http.routers.s3aled.rule=Host(`files.example.com`)
      - traefik.http.routers.s3aled.entrypoints=websecure
      - traefik.http.routers.s3aled.tls.certresolver=letsencrypt
      - traefik.http.services.s3aled.loadbalancer.server.port=8080
networks:
  traefik:
    external: true
```

Replace `traefik`, `websecure` and `letsencrypt` with the names of your installation.
</details>

> [!CAUTION]
> With `TRUST_PROXY=true`, which Docker sets, S3aled believes the address the proxy gives. Keep its port closed to the internet: only the proxy should reach it.

## Linux, without Docker

As a system service, for Ubuntu, Debian, Fedora and other systems with `systemd`:

```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install-server.sh | sudo sh -s -- files.example.com
```

It downloads S3aled and Node.js, checks them, and starts the service. Then put a [proxy](#behind-your-own-proxy) in front.

| What | Where |
| --- | --- |
| Program | `/opt/s3aled` |
| Data | `/var/lib/s3aled` |
| Settings | `/etc/s3aled.env`, then `sudo systemctl restart s3aled` |
| Log | `journalctl -u s3aled` |

## From the source code

```sh
git clone https://github.com/Bastian-Noel/S3aled.git
cd S3aled
docker compose up -d --build
docker compose logs s3aled
```

The last command shows the link that creates the first account. For a domain, a tunnel or a NAS, write the `.env` file first:

| Situation | `.env` |
| --- | --- |
| Server with a domain | `PUBLIC_URL=https://files.example.com`<br>`COMPOSE_PROFILES=https`<br>`S3ALED_DOMAIN=files.example.com` |
| Cloudflare Tunnel | `PUBLIC_URL=https://files.example.com`<br>`COMPOSE_PROFILES=tunnel`<br>`TUNNEL_TOKEN=…` |
| Own proxy | `PUBLIC_URL=https://files.example.com` |

## First steps

1. The link with the code opens the creation of the **first account**. It has every right: choose a long password.
2. An assistant asks **where to keep the files**. The disk of the server is ready at once; [S3 or R2](storage.md) suits large volumes.
3. Name, limits and e-mail can wait. **Skip** leaves a good default.
4. Send yourself a file, and open the link on your phone.
5. Turn on the [backups](maintain.md#backups). It takes one minute.

### Find the installation code

It is in the log. It changes at every start, and works once.

| Installation | Command |
| --- | --- |
| Docker | `docker compose logs s3aled`, in its folder |
| Linux service | `journalctl -u s3aled \| grep "Installation code"` |
| Windows, portable | the open window |

## If it does not work

| What you see | What to do |
| --- | --- |
| « Docker is not started » | Open Docker Desktop, wait until it says *running*, run the command again |
| « denied », when downloading the image | An old sign-in to GitHub is saved in Docker. Run `docker logout ghcr.io`, then start again |
| The page does not open, on a server | Check that the domain points to the server, and that ports 80 and 443 are open |
| « port is already allocated » | Another program uses it. Write `S3ALED_PORT=8081` in `.env`, and the same port in `PUBLIC_URL` |
| The page opens, but sending fails at once | `PUBLIC_URL` must be exactly the address in your browser. With S3 or R2, check the [CORS rule](storage.md#allow-the-site-cors) |
| « The database exists but its secrets are missing » | Put `secrets.json` back in the data folder, from your copy |

More answers in the [questions](faq.md).

---

[Documentation](README.md) · **Next:** [Settings](settings.md) · [Storage](storage.md)
