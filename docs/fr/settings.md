# Réglages

Presque tout se choisit à l'écran, dans l'**Administration**. Un petit fichier, `.env`, contient ce qu'il faut savoir avant de démarrer.

Près de 150 réglages, tous dans [la liste complète](all-settings.md). Voici d'abord les six qui changent tout.

## 1. Les profils : une règle pour tout un groupe

<img src="../assets/fr/settings-profiles.svg" alt="On passe la taille d'un envoi de 10 à 100 Go dans le profil : Léa et Karim suivent, l'exception d'Inès reste à 50 Go" width="100%">

Créez un profil par équipe : place, taille, chiffrement, partages, thèmes. Changez-le, tout le groupe suit.

**Où :** Personnes, Profils de comptes · **En détail :** [les sept onglets](#les-profils)

## 2. Les automatisations : quand… alors…

<img src="../assets/fr/settings-automations.svg" alt="Quand le stockage utilisé atteint 80 %, une alerte part au compte" width="100%">

Une limite approche, un compte s'ouvre, un mois commence : S3aled prévient ou recharge tout seul. Une simulation montre qui serait touché, sans rien faire.

**Où :** Personnes, Profils de comptes, Automatisations · **En détail :** [conditions, actions et formules](automations.md)

## 3. Les stockages : un ou plusieurs

<img src="../assets/fr/storage.svg" alt="Quand un stockage est plein, le suivant prend le relais" width="100%">

Disque du serveur, S3, R2 ou MinIO, ensemble si vous voulez. L'un est plein : le suivant continue.

**Où :** Stockage, Stockages · **En détail :** [ajouter un stockage](storage.md)

## 4. La répartition : chaque fichier à sa place

<img src="../assets/fr/settings-routing.svg" alt="Les gros fichiers vont dans Archive, les envois chiffrés sur le serveur, le reste dans le stockage principal" width="100%">

Choisissez selon la taille, le type, le chiffrement, le profil ou l'origine. **Où irait ce fichier ?** essaie vos règles sans rien envoyer.

**Où :** Stockage, Répartition · **En détail :** [plusieurs stockages](storage.md#plusieurs-stockages)

## 5. La connexion d'entreprise (OIDC)

<img src="../assets/fr/settings-oidc.svg" alt="La personne clique, l'entreprise vérifie, S3aled ouvre le compte avec le bon profil" width="100%">

Microsoft, Google, Okta, Keycloak ou un autre. Chaque domaine d'e-mail a sa règle, et un groupe peut recevoir son propre profil. Google n'envoie pas les groupes.

**Où :** Personnes, Comptes, Connexion OIDC puis Domaines · **En détail :** [comptes](accounts.md)

## 6. Les e-mails : votre serveur, vos mots

<img src="../assets/fr/settings-email.svg" alt="Le modèle se remplit, passe par votre fournisseur et arrive dans la boîte de Léa" width="100%">

Choisissez votre fournisseur, testez, puis réécrivez chaque message avec un aperçu.

**Où :** Service, E-mails · **En détail :** [e-mails](email.md)

## Trouver un réglage

Ouvrez `/admin`. En haut, cinq groupes. À gauche, les pages du groupe. Sur la page, des onglets.

<img src="../assets/fr/settings-map.svg" alt="Les cinq groupes de l'administration et leurs pages : Suivi, Personnes, Stockage, Service, Public" width="100%">

Plus rapide : appuyez sur `Ctrl K` et tapez un mot. Le réglage choisi s'ouvre et s'éclaire.

<img src="../assets/fr/settings-search.svg" alt="On tape « session », on choisit un résultat, la page s'ouvre sur le bon réglage" width="100%">

| Je veux… | J'ouvre |
| --- | --- |
| Changer le nom ou le logo | **Public, Identité** |
| Permettre de plus gros fichiers | **Personnes, Profils de comptes, Limites** |
| Faire durer les liens plus longtemps | **Personnes, Profils de comptes, Limites** |
| Ajouter un stockage | **Stockage, Stockages** |
| Laisser une équipe créer ses comptes | **Personnes, Comptes, Domaines** |
| Rendre le chiffrement obligatoire | **Personnes, Profils de comptes, Dépôt** |
| Envoyer des e-mails | **Service, E-mails** |
| Être prévenu d'un problème | **Suivi, Alertes, Réglages** |
| Fermer le site un moment | **Service, Exploitation, Maintenance** |

Un administrateur ne voit que les pages permises par ses droits. En bas d'une page, **À régler aussi ailleurs** mène aux réglages qui vont avec.

## Ce que contient chaque page

### Suivi : ce qui se passe

| Page | On y trouve |
| --- | --- |
| **Vue d'ensemble** | L'état du service et ce qui vous attend |
| **Statistiques** | Activité, fichiers, partages, comptes, et l'état du moment |
| **Alertes** | Les alertes en cours et rangées. L'onglet **Réglages** choisit lesquelles vous préviennent, et à quelles adresses |
| **Demandes de limites** | Les demandes de place ou de crédits, à accepter ou refuser |
| **Signalements** | Les liens signalés par des visiteurs, et leur blocage |
| **Journal** | Qui a fait quoi, et quand |

### Personnes : qui entre, avec quels droits

| Page | Onglet | On y règle |
| --- | --- | --- |
| **Comptes** | Liste | Créer, modifier, désactiver un compte. Lui donner un rôle, un profil, une exception |
| | Domaines | Qui peut ouvrir un compte selon son adresse e-mail |
| | Connexion OIDC | La connexion avec le compte de l'entreprise |
| **Profils de comptes** | | Tout ce qu'un groupe de personnes peut faire : voir [Les profils](#les-profils) |
| **Connexion et mots de passe** | Connexion | Durée d'une session, inactivité, nombre d'appareils, essais avant blocage |
| | Mots de passe | Longueur, caractères exigés, changement imposé, réinitialisation |
| | Phrases secrètes | Nombre de mots, dictionnaires, séparateur |

### Stockage : où vont les fichiers, combien de temps

| Page | On y règle |
| --- | --- |
| **Stockages** | Ajouter S3, R2 ou un disque, tester, mettre en pause, choisir le principal |
| **Répartition** | Quel fichier va où : taille, type, profil ou origine |
| **Limites** | La place de tout le service, et celle de chaque stockage |
| **Nettoyage** | Combien de temps garder les détails, l'historique et les fichiers reçus. Le nettoyage des restes |

### Service : ce qui fait tourner l'application

| Page | Onglet | On y règle |
| --- | --- | --- |
| **Tarification** | Affichage, Prix, Téléchargements, Avancé | La devise ou les jetons, le prix de l'envoi, du stockage et des téléchargements, les remises |
| **E-mails** | | Le serveur d'envoi, l'expéditeur, les modèles de messages |
| **Exploitation** | Maintenance | Fermer le site avec un message. Durée du journal |
| | Sauvegardes | La copie chiffrée de chaque jour, et où elle part |
| | Fonctions | Couper l'envoi, les partages, les demandes ou les liens invités pour tout le monde |
| | Limites techniques | Le nombre d'actions et de téléchargements par minute, la durée d'un envoi |
| | Configuration | Exporter et importer les réglages |
| | Valeurs du serveur | Ce qui a été lu dans `.env` |
| **Application installée** | Installation, Nom et icône, Affichage | S3aled comme une application, sur téléphone ou ordinateur |

### Public : ce que voient vos visiteurs

| Page | Onglet | On y règle |
| --- | --- | --- |
| **Identité** | Nom et thèmes, Logo, Favicon | Le nom, le thème par défaut, les images |
| **Pages légales** | Contact et pays, puis une page par onglet | Les textes que la loi demande : voir [Pages légales](legal.md) |
| **Données personnelles** | Demandes, Traitées, Pays et modèles | Les demandes de vos utilisateurs, et vos documents à garder |

## Les profils

Un profil règle tout un groupe d'un coup. Le profil **Par défaut** vaut pour tous ; les autres ne changent que ce qui diffère.

| Onglet | On y règle |
| --- | --- |
| **Limites** | Place, taille d'un fichier et d'un envoi, durée des liens, nombre d'envois et de téléchargements |
| **Dépôt** | Types de fichiers permis ou refusés, dossiers, ZIP, chiffrement, contrôle des fichiers, téléchargements illimités |
| **Partage** | Forme des liens, liens par e-mail ou réservés à des adresses, demandes de fichiers, liens invités |
| **Crédits et quotas** | Gratuit, budget par mois ou crédits. Alertes de consommation. Droit de demander plus |
| **Interface** | Le menu et son ordre, glisser-déposer, coller |
| **Compte et notifications** | Les thèmes au choix, le fuseau horaire, les notifications, le mot de passe |
| **Automatisations** | Des règles « quand… alors… », pour ce groupe |

## Ce que chacun règle pour soi

Dans **Paramètres**, une personne choisit pour elle seule, dans ce que son profil permet :

| Groupe | Pages |
| --- | --- |
| **Mon compte** | Vue d'ensemble, profil, apparence et langue, notifications |
| **Sécurité et données** | Mot de passe et double authentification, appareils connectés, crédits et limites, copie et suppression de ses données |

## Quelle valeur gagne

<img src="../assets/fr/settings-order.svg" alt="Durée d'un lien : 90 jours pour le service, 30 pour le profil, 60 pour le compte de Léa, 7 pour son envoi" width="100%">

1. **Le service** fixe un plafond : rien ne le dépasse.
2. **Le profil** donne la valeur de tout un groupe.
3. **Le compte** peut avoir une exception, plus large ou plus stricte.
4. **L'envoi** : chacun choisit, dans ce qui lui est permis.

Une valeur du service écrite dans `.env` passe avant l'écran. Vous pouvez la remplacer, puis y revenir :

<img src="../assets/fr/settings-lock.svg" alt="Le nom écrit dans .env s'affiche verrouillé. « Mettre ma valeur » le remplace, « Reprendre celle du serveur » revient en arrière" width="100%">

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
