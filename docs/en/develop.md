# Develop

## Start

You need [Node.js](https://nodejs.org) 22 and pnpm (`corepack enable`).

```sh
git clone https://github.com/Bastian-Noel/S3aled.git
cd S3aled
pnpm install
pnpm setup:local
pnpm dev
```

The site is on `http://localhost:5173`, the API on port 3000. `infra/docker-compose.yml` starts PostgreSQL and MinIO, if you want them.

> [!CAUTION]
> The cleanup deletes files it does not know. Never point a new database at a bucket that is already in use.

## Where things are

| Folder | Role |
| --- | --- |
| `apps/web` | The site: React and Vite |
| `apps/api` | The server: Fastify. `src/v2` holds the logic |
| `packages/contracts` | Types and checks shared by both, catalogue of settings |
| `packages/domain` | Rules without input or output: rights, costs |
| `packages/upload-client`, `download-client`, `client-core` | Sending, downloading, resuming |
| `packages/crypto` | Encryption |
| `packages/db`, `storage`, `auth`, `config` | Database, storages, sessions, `.env` |
| `install` | Installers and portable version |
| `scripts` | Building, checks, translation, pictures |
| `docs` | This documentation |

After a change in a package, build it: the applications read its `dist` folder.

## Check

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build && pnpm bundle && node scripts/smoke.mjs
node scripts/i18n.mjs
```

The last ones start the finished program and use it, then look for missing translations. GitHub runs the same on each pull request.

## Translate

The French sentence in the code is the key. Each language is a file of pairs:

| Texts | Folder |
| --- | --- |
| The site | `apps/web/src/locales/<language>/app.json` and `admin.json` |
| E-mails and server messages | `apps/api/src/locales/<language>.json` |

```sh
node scripts/i18n.mjs                    # what is missing
node scripts/i18n.mjs todo de            # the list for one language
node scripts/i18n.mjs merge de new.json  # adds a file of translations
```

- In code: `t("Envoyer")`, `t("Bonjour {name}", { name })`, and `tn` for plurals, whose forms are separated by ` || `.
- Keep what is between braces and tags as it is.
- A region, such as `fr-CA` or `en-GB`, holds only what differs from its language.

## Draw

The pictures come from `scripts/visuals`. Their texts are in `scripts/visuals/texts/<language>.json`:

```sh
node scripts/visuals/build.mjs
```

The look follows the [design charter](../project/design.md).

The page [All settings](all-settings.md) comes from the application's catalogue. After adding a setting: `node scripts/settings-list.mjs`.

## Publish a version

1. Complete the version in `CHANGELOG.md`, with its date.
2. Put the same number in `package.json`, then `node scripts/release-notes.mjs`.
3. `git tag v0.2.0`, then `git push origin v0.2.0`.

GitHub checks everything, builds the image for Intel, AMD and ARM, the archive and the Windows version, and opens the page of the version. The first time, make the package public in its GitHub settings.

## More

[Rules the code must keep](../project/invariants.md) · [API](../project/api.md) · [Settings graph](../project/settings-graph.md) · [Who we write for](../project/audience.fr.md) · [Contribute](../../CONTRIBUTING.md)

---

[Documentation](README.md)
