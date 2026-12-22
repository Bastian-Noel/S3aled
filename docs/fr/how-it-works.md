# Fonctionnement

![De l'expéditeur au destinataire](../assets/fr/flow.svg)

Le **navigateur** fait le gros du travail : compresser, chiffrer, découper, vérifier. Le **serveur** sait qui a le droit de faire quoi. Le **stockage** garde les fichiers.

```mermaid
flowchart LR
  B["Navigateur"] -- "ai-je le droit ?" --> A["Serveur S3aled"]
  A -- "adresse signée" --> B
  B == "le fichier, en morceaux" ==> S[("S3 / R2")]
  A --- D[("SQLite ou PostgreSQL")]
```

Avec S3 ou R2, les fichiers ne traversent jamais votre serveur : une petite machine suffit. Avec le disque du serveur, ils passent par lui.

## L'envoi

1. Le navigateur prépare les fichiers. Un dossier garde son organisation.
2. Le serveur vérifie les droits et les limites, et réserve la place.
3. Il donne des adresses valables peu de temps, une par morceau.
4. Le navigateur envoie plusieurs morceaux à la fois, plus ou moins selon la connexion.
5. Le serveur vérifie la taille et les morceaux, puis crée le lien.

## Quand quelque chose casse

![Une coupure n'est pas un échec](../assets/fr/resume.svg)

| Événement | À l'envoi | Au téléchargement |
| --- | --- | --- |
| Connexion perdue | Attend, puis envoie le morceau manquant | Continue à l'octet près |
| Plus rien n'arrive pendant un moment | Recommence le morceau | Continue |
| Adresse expirée | En demande une autre | Pareil, sans compter un second téléchargement |
| Page rechargée | Reprend quand le même fichier est choisi, s'il n'est pas chiffré | Recommence |

## Le chiffrement

![La clé n'arrive jamais au serveur](../assets/fr/encryption.svg)

Chaque fichier a sa clé, créée dans le navigateur. Le lien porte ce qui l'ouvre après le `#`, une partie que les navigateurs n'envoient jamais à un serveur. Détails et limites : [Sécurité](security.md).

## Le téléchargement

La page choisit la meilleure façon selon le navigateur et le fichier :

| Cas | Façon |
| --- | --- |
| Chrome ou Edge, sur ordinateur | Écrit directement dans le fichier choisi |
| Gros fichier, non chiffré | Confié au gestionnaire de téléchargements |
| Gros fichier chiffré | Déchiffré à mesure qu'il arrive |
| Gros fichier chiffré sur Safari ou iOS | D'abord gardé en mémoire, avec un avertissement |
| Tout dans un ZIP | Construit en mémoire : pour de gros volumes, prenez les fichiers un par un |

## Autour

- **Base de données** : SQLite dans un fichier, ou PostgreSQL pour plusieurs serveurs.
- **Travail régulier**, fait par le serveur lui-même : expirations, nettoyage, alertes, sauvegardes, automatisations.
- **Aucun pistage** : S3aled n'envoie aucune donnée d'usage à son auteur.

---

[Documentation](README.md) · **Suite :** [Sécurité](security.md) · [Développer](develop.md)
