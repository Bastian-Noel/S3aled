# Contribute

A correction of one word is welcome, and so is a big idea. *Vous pouvez écrire en français.*

| You want to… | Do this |
| --- | --- |
| Report a problem | [Open an issue](https://github.com/Bastian-Noel/S3aled/issues), with the version, the installation (Docker, Windows, Linux) and what you saw |
| Report a flaw | Follow [SECURITY.md](SECURITY.md), never in public |
| Correct a translation | Edit the file of your language, or just tell what is wrong in an issue |
| Say how an installation went | Very useful, above all for a NAS or macOS |
| Change the code | Read on |

## Translations

Files are in `apps/web/src/locales` and `apps/api/src/locales`. On the left, the French sentence, which must not change. On the right, yours. English, French and Spanish were checked on screen. The others need native readers.

[How it works](docs/en/develop.md#translate)

## Code

1. For anything bigger than a fix, open an issue first: we agree before you spend time.
2. [Set up the project](docs/en/develop.md), and make a branch.
3. Keep the [rules of the code](docs/project/invariants.md) and the [design charter](docs/project/design.md).
4. Add a test when you fix a bug.
5. Run the checks, then open the pull request. Say what changes for the user, with a picture if it shows.

```sh
pnpm typecheck && pnpm lint && pnpm test && node scripts/i18n.mjs
```

A new text is written in French in the code. Translate it if you can, or say so in the pull request.

## Licence of what you send

Your contribution is published under the [licence of the project](LICENSE.md) and its [additional permissions](LICENSE-EXCEPTIONS.md). By sending it, you allow the author to also include it in the written agreements those permissions provide for.

Send only what you wrote, or what you have the right to give.

## Between us

Be kind and precise. Disagree with ideas, not with people.
