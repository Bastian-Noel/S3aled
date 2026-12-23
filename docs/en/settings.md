# Settings

Nearly everything is chosen on screen, in **Administration**. A small file, `.env`, holds what must be known before starting.

Nearly 150 settings, all in [the full list](all-settings.md). First, the six that change everything.

## 1. Profiles: one rule for a whole group

<img src="../assets/en/settings-profiles.svg" alt="The size of a transfer goes from 10 to 100 GB in the profile: Lea and Karim follow, the exception of Ines stays at 50 GB" width="100%">

Create one profile per team: space, size, encryption, shares, themes. Change it, and the whole group follows.

**Where:** People, Account profiles · **In detail:** [the seven tabs](#profiles)

## 2. Automations: when… then…

<img src="../assets/en/settings-automations.svg" alt="When storage used reaches 80%, an alert goes to the account" width="100%">

A limit gets close, an account opens, a month begins: S3aled warns or tops up on its own. A simulation shows who would be affected, without doing anything.

**Where:** People, Account profiles, Automations · **In detail:** [conditions, actions and formulas](automations.md)

## 3. Storages: one or several

<img src="../assets/en/storage.svg" alt="When one storage is full, the next takes over" width="100%">

Server disk, S3, R2 or MinIO, together if you like. One is full: the next carries on.

**Where:** Storage, Storages · **In detail:** [add a storage](storage.md)

## 4. Distribution: each file in its place

<img src="../assets/en/settings-routing.svg" alt="Large files go to Archive, encrypted transfers to the server, the rest to the primary storage" width="100%">

Choose by size, type, encryption, profile or origin. **Where would this file go?** tries your rules without sending anything.

**Where:** Storage, Distribution · **In detail:** [several storages](storage.md#several-storages)

## 5. Company sign-in (OIDC)

<img src="../assets/en/settings-oidc.svg" alt="The person clicks, the company checks, S3aled opens the account with the right profile" width="100%">

Microsoft, Google, Okta, Keycloak or another. Each e-mail domain has its rule, and a group can get its own profile. Google does not send groups.

**Where:** People, Accounts, OIDC sign-in then Domains · **In detail:** [accounts](accounts.md)

## 6. E-mails: your server, your words

<img src="../assets/en/settings-email.svg" alt="The template fills in, goes through your provider and lands in Lea's inbox" width="100%">

Choose your provider, test, then rewrite each message with a preview.

**Where:** Service, Emails · **In detail:** [e-mail](email.md)

## Find a setting

Open `/admin`. At the top, five groups. On the left, the pages of the group. On the page, tabs.

<img src="../assets/en/settings-map.svg" alt="The five groups of the administration and their pages: Monitoring, People, Storage, Service, Public" width="100%">

Faster: press `Ctrl K` and type a word. The setting you pick opens and lights up.

<img src="../assets/en/settings-search.svg" alt="Type « session », pick a result, and the page opens on the right setting" width="100%">

| I want to… | I open |
| --- | --- |
| Change the name or the logo | **Public, Identity** |
| Allow larger files | **People, Account profiles, Limits** |
| Make links last longer | **People, Account profiles, Limits** |
| Add a storage | **Storage, Storages** |
| Let a team create its accounts | **People, Accounts, Domains** |
| Make encryption compulsory | **People, Account profiles, Upload** |
| Send e-mails | **Service, Emails** |
| Be told about a problem | **Monitoring, Alerts, Settings** |
| Close the site for a while | **Service, Operations, Maintenance** |

An administrator sees only the pages their rights allow. At the bottom of a page, **Also set elsewhere** leads to the settings that go with it.

## What each page holds

### Monitoring: what is happening

| Page | What you find |
| --- | --- |
| **Overview** | The state of the service and what is waiting for you |
| **Statistics** | Activity, files, shares, accounts, and the state right now |
| **Alerts** | Alerts in progress and archived. The **Settings** tab chooses which ones reach you, and at which addresses |
| **Limit requests** | Requests for space or credits, to accept or refuse |
| **Reports** | Links reported by visitors, and how to block them |
| **Activity log** | Who did what, and when |

### People: who gets in, with what rights

| Page | Tab | What you set |
| --- | --- | --- |
| **Accounts** | List | Create, edit, deactivate an account. Give it a role, a profile, an exception |
| | Domains | Who may open an account, from their e-mail address |
| | OIDC sign-in | Sign-in with the company account |
| **Account profiles** | | Everything a group of people can do: see [Profiles](#profiles) |
| **Sign-in and passwords** | Sign-in | Length of a session, inactivity, number of devices, attempts before blocking |
| | Passwords | Length, required characters, forced change, reset |
| | Passphrases | Number of words, dictionaries, separator |

### Storage: where files go, for how long

| Page | What you set |
| --- | --- |
| **Storages** | Add S3, R2 or a disk, test, pause, choose the primary one |
| **Distribution** | Which file goes where: size, type, profile or origin |
| **Limits** | The space of the whole service, and of each storage |
| **Cleanup** | How long to keep details, history and received files. Cleaning of leftovers |

### Service: what keeps the app running

| Page | Tab | What you set |
| --- | --- | --- |
| **Pricing** | Display, Prices, Downloads, Advanced | Currency or tokens, the price of sending, storing and downloading, discounts |
| **Emails** | | The mail server, the sender, the message templates |
| **Operations** | Maintenance | Close the site with a message. How long the log is kept |
| | Backups | The encrypted copy of each day, and where it goes |
| | Features | Turn off sending, shares, requests or guest links for everyone |
| | Technical limits | Actions and downloads per minute, how long an upload may take |
| | Configuration | Export and import the settings |
| | Server values | What was read from `.env` |
| **Installed app** | Installation, Name and icon, Display | S3aled as an app, on a phone or a computer |

### Public: what your visitors see

| Page | Tab | What you set |
| --- | --- | --- |
| **Identity** | Name and themes, Logo, Favicon | The name, the default theme, the images |
| **Legal pages** | Contact and countries, then one page per tab | The texts the law asks for: see [Legal pages](legal.md) |
| **Personal data** | Requests, Handled, Countries and templates | The requests of your users, and the documents you keep |

## Profiles

A profile sets a whole group at once. The **Default** profile is for everyone; the others change only what differs.

| Tab | What you set |
| --- | --- |
| **Limits** | Space, size of a file and of a transfer, how long links last, number of transfers and downloads |
| **Upload** | File types allowed or refused, folders, ZIP, encryption, file checks, unlimited downloads |
| **Share** | Link style, links by e-mail or reserved for addresses, file requests, guest links |
| **Credits and quotas** | Free, a monthly budget or credits. Usage alerts. The right to ask for more |
| **Interface** | The menu and its order, drag and drop, paste |
| **Account and notifications** | Themes to choose from, time zone, notifications, password |
| **Automations** | « When… then… » rules, for this group |

## What people set for themselves

In **Settings**, each person chooses for themselves, within what their profile allows:

| Group | Pages |
| --- | --- |
| **My account** | Overview, profile, appearance and language, notifications |
| **Security and data** | Password and two-step sign-in, connected devices, credits and limits, copy and deletion of their data |

## Which value wins

<img src="../assets/en/settings-order.svg" alt="How long a link lasts: 90 days for the service, 30 for the profile, 60 for Lea's account, 7 for her transfer" width="100%">

1. **The service** sets a ceiling: nothing exceeds it.
2. **The profile** gives the value for a whole group.
3. **The account** can have an exception, wider or stricter.
4. **The transfer**: each person chooses, within what they are allowed.

A service value written in `.env` comes before the screen. You can replace it, then go back to it:

<img src="../assets/en/settings-lock.svg" alt="The name written in .env shows locked. « Set my own value » replaces it, « Use the server's value » goes back" width="100%">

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
