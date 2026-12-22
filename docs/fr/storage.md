# Stockage

![Quand un stockage est plein, le suivant prend le relais](../assets/fr/storage.svg)

Les fichiers peuvent être gardés à un ou plusieurs endroits. **Administration, Stockage, Stockages** les liste ; l'étoile marque le principal.

| | Disque du serveur | S3, R2 et compatibles |
| --- | --- | --- |
| À préparer | Rien | Un compte chez un fournisseur, cinq minutes |
| Trajet des fichiers | Par votre serveur | Directement entre le navigateur et le stockage |
| Convient à | La maison, un petit groupe, un NAS | De gros volumes, beaucoup de monde, un petit serveur |
| Coût | Votre disque | Voir les prix de votre fournisseur |

Marche avec Cloudflare R2, Amazon S3, MinIO et les autres services qui parlent S3.

## Cloudflare R2, pas à pas

1. Chez Cloudflare, ouvrez **R2** et créez un bucket, par exemple `s3aled`. Laissez-le privé.
2. **Manage API tokens** : créez un jeton **Object Read & Write**, limité à ce bucket.
3. Gardez la page ouverte : elle montre la clé d'accès, la clé secrète et l'adresse, `https://….r2.cloudflarestorage.com`.
4. Dans S3aled : **Stockages**, **Ajouter un stockage**, **S3**. Collez les trois valeurs et le nom du bucket. Région : `auto`.
5. [Autorisez le site](#autoriser-le-site-cors), puis testez la connexion.

> [!WARNING]
> Donnez à S3aled un bucket vide, rien que pour lui. Le nettoyage supprime les fichiers qu'il ne connaît pas.

## Autoriser le site (CORS)

Le navigateur parle directement au stockage, qui doit donc accepter votre adresse. Chez R2 : le bucket, **Settings**, **CORS policy** :

```json
[
  {
    "AllowedOrigins": ["https://fichiers.example.com"],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["Content-Type", "Content-Length", "Range", "x-amz-*"],
    "ExposeHeaders": ["ETag", "Content-Range", "Content-Length"],
    "MaxAgeSeconds": 3600
  }
]
```

L'adresse n'a pas de `/` à la fin. `ETag` sert à envoyer, `Range` à reprendre un téléchargement.

## Disque du serveur

Chaque stockage a son dossier. Vous choisissez le classement (par compte, par profil…) et la place à garder libre. Pour proposer un autre disque, écrivez-le dans `.env` :

```ini
LOCAL_STORAGE_LOCATIONS=nas=/mnt/nas;archive=/mnt/archive
```

Avec Docker, donnez aussi le dossier au conteneur, dans `compose.override.yml` :

```yaml
services:
  s3aled:
    volumes:
      - /mnt/nas:/mnt/nas
```

## Plusieurs stockages

**Quand l'un est plein**, l'envoi passe au suivant. Quand tous le sont, les personnes le savent avant de choisir leurs fichiers, et vous recevez une alerte.

**Pour répartir les fichiers**, ouvrez **Répartition** : dans l'ordre, vers le moins rempli, ou par part. Fixez une capacité à chaque stockage si vous voulez.

**Pour envoyer certains fichiers ailleurs**, ajoutez une règle : selon la taille, le type, le profil du compte ou l'origine. La première qui correspond gagne. Un essai dit où irait un fichier, sans rien envoyer.

Un stockage qui contient encore des fichiers ne peut pas être supprimé. Désactivez-le : il ne reçoit plus rien, et ses fichiers restent lisibles.

## Limites et nettoyage

- **Limites** : la place pour tout le service et pour chacun.
- **Nettoyage** : combien de temps les choses sont gardées.

| Quoi | Gardé par défaut |
| --- | --- |
| Fichiers d'un partage | Jusqu'à son expiration ou son retrait |
| Fichiers reçus par une demande | 7 jours après son expiration |
| Détails d'un partage terminé | 30 jours, puis seulement son volume et son coût |
| Sessions fermées, e-mails envoyés, envois inachevés | 30 jours |
| Journal | 365 jours |

---

[Documentation](README.md) · **Suite :** [E-mails](email.md) · [Comptes](accounts.md)
