# Storage

![When one storage is full, the next takes over](../assets/en/storage.svg)

Files can be kept in one place or several. **Administration, Storage, Storages** lists them; the star marks the main one.

| | Disk of the server | S3, R2 and compatible |
| --- | --- | --- |
| To set up | Nothing | An account with a provider, five minutes |
| Path of the files | Through your server | Straight between the browser and the storage |
| Suits | Home, small groups, a NAS | Large volumes, many people, a small server |
| Cost | Your disk | See your provider's prices |

Works with Cloudflare R2, Amazon S3, MinIO and other services that speak S3.

## Cloudflare R2, step by step

1. In Cloudflare, open **R2** and create a bucket, for example `s3aled`. Leave it private.
2. **Manage API tokens**, create a token with **Object Read & Write**, limited to this bucket.
3. Keep the page open: it shows the access key, the secret key and the endpoint, `https://….r2.cloudflarestorage.com`.
4. In S3aled: **Storages**, **Add storage**, **S3**. Paste the three values and the name of the bucket. Region: `auto`.
5. [Allow the site](#allow-the-site-cors), then test the connection.

> [!WARNING]
> Give S3aled an empty bucket of its own. The cleanup deletes files it does not know.

## Allow the site (CORS)

The browser speaks to the storage directly, so the storage must accept your address. In R2: the bucket, **Settings**, **CORS policy**:

```json
[
  {
    "AllowedOrigins": ["https://files.example.com"],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["Content-Type", "Content-Length", "Range", "x-amz-*"],
    "ExposeHeaders": ["ETag", "Content-Range", "Content-Length"],
    "MaxAgeSeconds": 3600
  }
]
```

The address has no final `/`. `ETag` is needed to send, `Range` to resume a download.

## Disk of the server

Each storage gets its own folder. You choose how files are sorted (by account, by profile…) and how much room stays free. To offer another disk, write it in `.env`:

```ini
LOCAL_STORAGE_LOCATIONS=nas=/mnt/nas;archive=/mnt/archive
```

With Docker, the folder must also be given to the container, in `compose.override.yml`:

```yaml
services:
  s3aled:
    volumes:
      - /mnt/nas:/mnt/nas
```

## Several storages

**When one is full**, sending moves to the next. When all are full, people are told before they choose their files, and you receive an alert.

**To spread files**, open **Distribution**: in order, to the least filled, or by share. Set a capacity for each storage if you wish.

**To send some files elsewhere**, add a rule: by size, type, account profile or origin. The first that matches wins. **Test** tells where a file would go, without sending anything.

A storage that still holds files cannot be removed. Turn it off: it receives nothing more, and its files stay readable.

## Limits and cleanup

- **Limits**: room for the whole service and for each person.
- **Cleanup**: how long things are kept.

| What | Kept by default |
| --- | --- |
| Files of a share | Until it expires or is revoked |
| Files received by a request | 7 days after it expires |
| Details of a finished share | 30 days, then only its volume and cost |
| Closed sessions, sent e-mails, unfinished transfers | 30 days |
| Activity log | 365 days |

---

[Documentation](README.md) · **Next:** [E-mail](email.md) · [Accounts](accounts.md)
