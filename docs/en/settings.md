# Settings

Nearly everything is chosen on screen, in **Administration**. A small file, `.env`, holds what must be known before starting.

## Where a setting comes from

1. **`.env`**, if it is written there. The screen then shows it locked, and **Set my own value** replaces it.
2. **Administration**, for the whole service.
3. **The account profile**, which can be stricter or more generous for some people.
4. **The account itself**, for an exception.

After a change in `.env`: `docker compose up -d`, or `sudo systemctl restart s3aled`.

## The `.env` file

### Address and network

| Name | Use | Default |
| --- | --- | --- |
| `PUBLIC_URL` | Address of the site, exactly as in the browser | `http://localhost:8080` |
| `S3ALED_PORT` | Port on this machine (Docker) | `8080` |
| `S3ALED_BIND` | `0.0.0.0` opens it to the local network (Docker) | `127.0.0.1` |
| `S3ALED_DATA` | Folder of the data (Docker) | a Docker volume |
| `S3ALED_VERSION` | Version to run (Docker) | `latest` |
| `COMPOSE_PROFILES` | `https`, `tunnel`, `postgres`, or several with commas | none |
| `S3ALED_DOMAIN` | Domain of the certificate, with `https` | |
| `TUNNEL_TOKEN` | Token of the Cloudflare tunnel | |
| `TRUST_PROXY` | Believe the visitor's address given by the proxy | `true` in Docker |

### Data

| Name | Use | Default |
| --- | --- | --- |
| `DATA_DIR` | Database, secrets, backups, files on disk (without Docker) | `data` |
| `LOCAL_STORAGE_ROOT` | Folder of the files kept on the server's disk | `DATA_DIR/files` |
| `LOCAL_STORAGE_LOCATIONS` | Other folders offered, as `nas=/mnt/nas;ssd=/mnt/ssd` | |
| `BACKUP_DIR` | Folder of the backups | `DATA_DIR/backups` |
| `DATABASE_DRIVER` | `sqlite` or `postgresql` | `sqlite` |
| `DATABASE_URL` | Address of PostgreSQL | |
| `SESSION_SECRET`, `TOKEN_PEPPER` | Secrets of the installation, 32 characters or more, both or none | created in `DATA_DIR/secrets.json` |

> [!CAUTION]
> Never change the secrets of an installation in use: existing links and sessions would stop working.

### Storage, e-mail and other settings

| Name | Use |
| --- | --- |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | A first [S3 storage](storage.md) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_FROM_NAME` | [E-mail](email.md) |
| `ALERT_EMAILS`, `APP_NAME`, `DEFAULT_THEME`, `CURRENCY`, `MAINTENANCE_MODE`, `MAINTENANCE_MESSAGE`, `AUDIT_RETENTION_DAYS`, `SESSION_TTL_HOURS`, `PWA_ENABLED` | The setting of the same name |
| `S3ALED__SECTION__SETTING` | Any other, for example `S3ALED__SECURITY__SESSION_TTL_HOURS=12` |
| `UPLOAD_MAX_FILE_SIZE_BYTES` | Largest file the service will ever accept. Default: 500 GiB |
| `PRESIGNED_URL_TTL_SECONDS` | Life of a storage permission, 60 to 3600. Default: 1800 |
| `LOG_LEVEL` | `error`, `warn`, `info` or `debug` |

**Administration, Operations, Server values** lists what was read, and what was not understood. Passwords are never shown.

## PostgreSQL

SQLite is right for one server, and needs nothing. PostgreSQL is for several servers, or if you already manage one.

```ini
COMPOSE_PROFILES=postgres
POSTGRES_PASSWORD=a-long-password
DATABASE_DRIVER=postgresql
DATABASE_URL=postgresql://s3aled:a-long-password@postgres:5432/s3aled
```

Choose before starting: there is no conversion from one to the other. The built-in backups cover SQLite only; use `pg_dump` for PostgreSQL.

## Copy the settings to another installation

**Administration, Operations, Configuration** exports the sections you tick to a YAML file. On import, it first shows what would change. Accounts, files and links are not in it. Passwords are left out, unless you give a password that encrypts them.

---

[Documentation](README.md) · **Next:** [Storage](storage.md) · [E-mail](email.md)
