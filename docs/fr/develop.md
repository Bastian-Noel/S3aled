# Développer

## Démarrer

Il faut [Node.js](https://nodejs.org) 22 et pnpm (`corepack enable`).

```sh
git clone https://github.com/Bastian-Noel/S3aled.git
cd S3aled
pnpm install
pnpm setup:local
pnpm dev
```

Le site est sur `http://localhost:5173`, l'API sur le port 3000. `infra/docker-compose.yml` démarre PostgreSQL et MinIO, si vous en voulez.

> [!CAUTION]
> Le nettoyage supprime les fichiers qu'il ne connaît pas. Ne branchez jamais une base neuve sur un bucket déjà utilisé.

## Où sont les choses

| Dossier | Rôle |
| --- | --- |
| `apps/web` | Le site : React et Vite |
| `apps/api` | Le serveur : Fastify. La logique est dans `src/v2` |
| `packages/contracts` | Types et contrôles partagés, catalogue des réglages |
| `packages/domain` | Règles sans entrée ni sortie : droits, coûts |
| `packages/upload-client`, `download-client`, `client-core` | Envoi, téléchargement, reprise |
| `packages/crypto` | Chiffrement |
| `packages/db`, `storage`, `auth`, `config` | Base, stockages, sessions, `.env` |
| `install` | Installateurs et version portable |
| `scripts` | Construction, contrôles, traduction, images |
| `docs` | Cette documentation |

Après un changement dans un paquet, construisez-le : les applications lisent son dossier `dist`.

## Vérifier

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build && pnpm bundle && node scripts/smoke.mjs
node scripts/i18n.mjs
```

Les derniers démarrent le programme fini et s'en servent, puis cherchent les traductions manquantes. GitHub fait la même chose à chaque proposition.

## Traduire

La phrase française du code est la clé. Chaque langue est un fichier de paires :

| Textes | Dossier |
| --- | --- |
| Le site | `apps/web/src/locales/<langue>/app.json` et `admin.json` |
| E-mails et messages du serveur | `apps/api/src/locales/<langue>.json` |

```sh
node scripts/i18n.mjs                       # ce qui manque
node scripts/i18n.mjs todo de               # la liste d'une langue
node scripts/i18n.mjs merge de nouveau.json # ajoute un fichier de traductions
```

- Dans le code : `t("Envoyer")`, `t("Bonjour {name}", { name })`, et `tn` pour les pluriels, dont les formes sont séparées par ` || `.
- Gardez tel quel ce qui est entre accolades et entre balises.
- Une région, comme `fr-CA` ou `en-GB`, ne contient que ses différences avec la langue.

## Dessiner

Les images viennent de `scripts/visuals`. Leurs textes sont dans `scripts/visuals/texts/<langue>.json` :

```sh
node scripts/visuals/build.mjs
```

L'apparence suit la [charte graphique](../project/design.md).

La page [Tous les réglages](all-settings.md) vient du catalogue de l'application. Après avoir ajouté un réglage : `node scripts/settings-list.mjs`.

## Publier une version

1. Complétez la version dans `CHANGELOG.md`, avec sa date.
2. Mettez le même numéro dans `package.json`, puis `node scripts/release-notes.mjs`.
3. `git tag v0.2.0`, puis `git push origin v0.2.0`.

GitHub vérifie tout, construit l'image pour Intel, AMD et ARM, l'archive et la version Windows, et ouvre la page de la version. La première fois, rendez le paquet public dans ses réglages GitHub.

## Aller plus loin

[Règles que le code doit garder](../project/invariants.md) · [API](../project/api.md) · [Graphe des réglages](../project/settings-graph.md) · [Pour qui nous écrivons](../project/audience.fr.md) · [Contribuer](../../CONTRIBUTING.md)

---

[Documentation](README.md)
