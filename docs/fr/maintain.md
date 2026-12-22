# Mettre à jour, sauvegarder, déplacer

## Mettre à jour

1. Lisez « To do » (à faire) dans le [journal des changements](../../CHANGELOG.md).
2. Dans **Administration, Exploitation, Sauvegardes** : **Sauvegarder maintenant**.
3. Mettez à jour :

| Installation | Comment |
| --- | --- |
| Docker, par l'installateur | Relancez la commande d'installation |
| Docker, à la main | `docker compose pull`, puis `docker compose up -d` |
| Depuis le code source | `git pull`, puis `docker compose up -d --build` |
| Service Linux | Relancez `install-server.sh` |
| Windows, sans Docker | Décompressez la nouvelle version ailleurs, puis mettez-y le dossier `data` |

La base s'adapte au démarrage. Le service coupe quelques secondes, et les envois reprennent.

Pour rester sur une version, écrivez `S3ALED_VERSION=0.2.0` dans `.env`.

## Sauvegardes

![Une sauvegarde que vous seul pouvez ouvrir](../assets/fr/backup.svg)

1. **Administration, Exploitation, Sauvegardes** : activez-les.
2. Votre navigateur crée une clé et la télécharge. **Gardez-la loin du serveur.** Sans elle, personne ne peut ouvrir une sauvegarde.
3. Cochez les stockages qui doivent en recevoir une copie.

Une sauvegarde est faite chaque jour, et les sept derniers jours sont gardés. Une alerte vous prévient si l'une échoue.

| Compris | Non compris |
| --- | --- |
| Comptes, liens, réglages, historique | Les fichiers envoyés |
| | `secrets.json` et `.env` : gardez-en une copie, la base restaurée en a besoin |

Cela couvre SQLite, la base par défaut. Pour PostgreSQL, utilisez `pg_dump` ou les sauvegardes de votre hébergeur.

## Restaurer

> [!WARNING]
> Les fichiers envoyés après la sauvegarde lui sont inconnus, et le nettoyage supprime les fichiers inconnus une minute après le démarrage. Pour les garder, ouvrez **Stockage, Nettoyage** et coupez-le avant.

1. Arrêtez S3aled.
2. Ouvrez la sauvegarde avec votre clé.

   **Docker**, avec la sauvegarde et la clé dans le dossier de `compose.yml` :
   ```sh
   docker compose run --rm --no-deps -v "$PWD":/in s3aled \
     node restore-backup.mjs /in/database.backup /in/key.pem /data/restored.sqlite
   ```
   **Sans Docker**, dans le dossier du programme :
   ```sh
   node restore-backup.mjs database.backup key.pem restored.sqlite
   ```
3. Dans le dossier des données, mettez de côté `application.sqlite`, `application.sqlite-wal` et `application.sqlite-shm`.
4. Mettez-y `restored.sqlite`, renommé `application.sqlite`.
5. Vérifiez que `secrets.json` est celui de l'époque de la sauvegarde, puis démarrez.

## Revenir à la version d'avant

Une version plus ancienne ne sait pas toujours lire une base plus récente. Arrêtez, restaurez la sauvegarde faite avant la mise à jour, remettez l'ancien numéro dans `S3ALED_VERSION`, démarrez.

## Changer de machine

1. Arrêtez S3aled.
2. Copiez tout le dossier des données, et `.env`.
3. Installez sur la nouvelle machine, avec le même `PUBLIC_URL` si l'adresse ne change pas.
4. Mettez le dossier des données en place avant le premier démarrage.

Les liens continuent de marcher si l'adresse est la même.

<details>
<summary><b>Copier un volume Docker</b></summary>

```sh
docker compose stop
docker run --rm -v s3aled_data:/data -v "$PWD":/out alpine tar czf /out/s3aled-data.tar.gz -C /data .
```

`docker volume ls` donne le nom exact du volume.
</details>

## Désinstaller

| Installation | Commande |
| --- | --- |
| Docker | `docker compose down` dans son dossier. Les données restent |
| Service Linux | `sudo systemctl disable --now s3aled` |
| Windows, sans Docker | Supprimez le dossier |

> [!CAUTION]
> `docker compose down -v` supprime aussi les données, pour de bon. Les fichiers gardés dans S3 ou R2 restent chez votre fournisseur.

---

[Documentation](README.md) · **Suite :** [Questions](faq.md)
