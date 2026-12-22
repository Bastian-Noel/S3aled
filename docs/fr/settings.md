# Réglages

Presque tout se choisit à l'écran, dans l'**Administration**. Un petit fichier, `.env`, contient ce qu'il faut savoir avant de démarrer.

## D'où vient un réglage

1. **`.env`**, s'il y est écrit. L'écran le montre alors verrouillé, et **Mettre ma valeur** le remplace.
2. **L'administration**, pour tout le service.
3. **Le profil du compte**, plus strict ou plus large pour certaines personnes.
4. **Le compte lui-même**, pour une exception.

Après un changement dans `.env` : `docker compose up -d`, ou `sudo systemctl restart s3aled`.

## Le fichier `.env`

### Adresse et réseau

| Nom | Rôle | Par défaut |
| --- | --- | --- |
| `PUBLIC_URL` | Adresse du site, exactement comme dans le navigateur | `http://localhost:8080` |
| `S3ALED_PORT` | Port sur cette machine (Docker) | `8080` |
| `S3ALED_BIND` | `0.0.0.0` l'ouvre au réseau local (Docker) | `127.0.0.1` |
| `S3ALED_DATA` | Dossier des données (Docker) | un volume Docker |
| `S3ALED_VERSION` | Version à utiliser (Docker) | `latest` |
| `COMPOSE_PROFILES` | `https`, `tunnel`, `postgres`, ou plusieurs avec des virgules | aucun |
| `S3ALED_DOMAIN` | Domaine du certificat, avec `https` | |
| `TUNNEL_TOKEN` | Jeton du tunnel Cloudflare | |
| `TRUST_PROXY` | Croire l'adresse du visiteur donnée par le proxy | `true` avec Docker |

### Données

| Nom | Rôle | Par défaut |
| --- | --- | --- |
| `DATA_DIR` | Base, secrets, sauvegardes, fichiers sur disque (sans Docker) | `data` |
| `LOCAL_STORAGE_ROOT` | Dossier des fichiers gardés sur le disque du serveur | `DATA_DIR/files` |
| `LOCAL_STORAGE_LOCATIONS` | Autres dossiers proposés, comme `nas=/mnt/nas;ssd=/mnt/ssd` | |
| `BACKUP_DIR` | Dossier des sauvegardes | `DATA_DIR/backups` |
| `DATABASE_DRIVER` | `sqlite` ou `postgresql` | `sqlite` |
| `DATABASE_URL` | Adresse de PostgreSQL | |
| `SESSION_SECRET`, `TOKEN_PEPPER` | Secrets de l'installation, 32 caractères ou plus, les deux ou aucun | créés dans `DATA_DIR/secrets.json` |

> [!CAUTION]
> Ne changez jamais les secrets d'une installation en service : les liens et les sessions en cours cesseraient de marcher.

### Stockage, e-mails et autres réglages

| Nom | Rôle |
| --- | --- |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | Un premier [stockage S3](storage.md) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_FROM_NAME` | Les [e-mails](email.md) |
| `ALERT_EMAILS`, `APP_NAME`, `DEFAULT_THEME`, `CURRENCY`, `MAINTENANCE_MODE`, `MAINTENANCE_MESSAGE`, `AUDIT_RETENTION_DAYS`, `SESSION_TTL_HOURS`, `PWA_ENABLED` | Le réglage du même nom |
| `S3ALED__SECTION__REGLAGE` | Tout autre réglage, par exemple `S3ALED__SECURITY__SESSION_TTL_HOURS=12` |
| `UPLOAD_MAX_FILE_SIZE_BYTES` | Plus gros fichier que le service acceptera jamais. Par défaut : 500 Gio |
| `PRESIGNED_URL_TTL_SECONDS` | Durée d'une autorisation du stockage, de 60 à 3600. Par défaut : 1800 |
| `LOG_LEVEL` | `error`, `warn`, `info` ou `debug` |

**Administration, Exploitation, Valeurs du serveur** montre ce qui a été lu, et ce qui n'a pas été compris. Les mots de passe ne sont jamais affichés.

## PostgreSQL

SQLite convient à un seul serveur, et ne demande rien. PostgreSQL sert à plusieurs serveurs, ou si vous en gérez déjà un.

```ini
COMPOSE_PROFILES=postgres
POSTGRES_PASSWORD=un-long-mot-de-passe
DATABASE_DRIVER=postgresql
DATABASE_URL=postgresql://s3aled:un-long-mot-de-passe@postgres:5432/s3aled
```

Choisissez avant de démarrer : il n'y a pas de conversion de l'un à l'autre. Les sauvegardes intégrées ne couvrent que SQLite ; pour PostgreSQL, utilisez `pg_dump`.

## Copier les réglages vers une autre installation

**Administration, Exploitation, Configuration** exporte les sections cochées dans un fichier YAML. À l'import, l'écran montre d'abord ce qui changerait. Les comptes, les fichiers et les liens n'y sont pas. Les mots de passe non plus, sauf si vous donnez un mot de passe qui les chiffre.

---

[Documentation](README.md) · **Suite :** [Stockage](storage.md) · [E-mails](email.md)
