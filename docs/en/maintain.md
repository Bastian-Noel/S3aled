# Update, back up, move

## Update

1. Read « To do » in the [changelog](../../CHANGELOG.md).
2. In **Administration, Operations, Backups**: **Back up now**.
3. Update:

| Installation | How |
| --- | --- |
| Docker, by the installer | Run the installation command again |
| Docker, by hand | `docker compose pull`, then `docker compose up -d` |
| From the source code | `git pull`, then `docker compose up -d --build` |
| Linux service | Run `install-server.sh` again |
| Windows, portable | Unpack the new version elsewhere, then move the `data` folder into it |

The database adapts at start. The service stops for a few seconds, and transfers resume.

To stay on a version, write `S3ALED_VERSION=0.2.0` in `.env`.

## Backups

![A backup only you can open](../assets/en/backup.svg)

1. **Administration, Operations, Backups**: turn them on.
2. Your browser creates a key and downloads it. **Keep it away from the server.** Without it, no backup can be opened, by anyone.
3. Tick the storages that should receive a copy.

One backup is made each day, and the last seven days are kept. An alert tells you if one fails.

| Included | Not included |
| --- | --- |
| Accounts, links, settings, history | The files people sent |
| | `secrets.json` and `.env`: keep a copy, the restored database needs them |

This covers SQLite, the default. For PostgreSQL, use `pg_dump` or your host's backups.

## Restore

> [!WARNING]
> Files sent after the backup are unknown to it, and the cleanup deletes unknown files one minute after the start. To keep them, open **Storage, Cleanup** and turn it off before that.

1. Stop S3aled.
2. Open the backup with your key.

   **Docker**, with the backup and the key in the folder of `compose.yml`:
   ```sh
   docker compose run --rm --no-deps -v "$PWD":/in s3aled \
     node restore-backup.mjs /in/database.backup /in/key.pem /data/restored.sqlite
   ```
   **Without Docker**, in the program folder:
   ```sh
   node restore-backup.mjs database.backup key.pem restored.sqlite
   ```
3. In the data folder, set aside `application.sqlite`, `application.sqlite-wal` and `application.sqlite-shm`.
4. Put `restored.sqlite` there, named `application.sqlite`.
5. Check that `secrets.json` is the one from the time of the backup, then start.

## Go back to the previous version

An older version may not read a newer database. Stop, restore the backup made before the update, set the old number in `S3ALED_VERSION`, start.

## Move to another machine

1. Stop S3aled.
2. Copy the whole data folder, and `.env`.
3. Install on the new machine, with the same `PUBLIC_URL` if the address does not change.
4. Put the data folder in place before the first start.

Links keep working if the address is the same.

<details>
<summary><b>Copy a Docker volume</b></summary>

```sh
docker compose stop
docker run --rm -v s3aled_data:/data -v "$PWD":/out alpine tar czf /out/s3aled-data.tar.gz -C /data .
```

`docker volume ls` gives the exact name of the volume.
</details>

## Uninstall

| Installation | Command |
| --- | --- |
| Docker | `docker compose down` in its folder. The data stays |
| Linux service | `sudo systemctl disable --now s3aled` |
| Windows, portable | Delete the folder |

> [!CAUTION]
> `docker compose down -v` also deletes the data, for good. Files kept in S3 or R2 stay with your provider.

---

[Documentation](README.md) · **Next:** [Questions](faq.md)
