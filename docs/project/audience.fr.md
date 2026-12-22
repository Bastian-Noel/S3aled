# À qui parle S3aled

Ce document décide de ce que disent le README et la documentation, et dans quel ordre. Il sert à qui écrit une page ou une traduction.

## Cibles

| Rang | Qui | Ce qui les fait choisir S3aled |
| --- | --- | --- |
| **Principale** | La personne qui installe un service de transfert pour elle ou pour un petit groupe : association, école, atelier, petite entreprise, famille | Garder ses fichiers chez soi, sans abonnement ni limite de taille décidée par un autre |
| **Secondaire** | L'administrateur qui héberge déjà des services | S3 ou R2, plusieurs stockages, comptes et limites, connexion d'entreprise, sauvegardes |
| **Indirecte** | Ceux qui envoient ou reçoivent sans rien installer | Ils ne lisent pas le README : l'interface leur suffit |

## Personas

### Nadia, trésorière d'une association *(principale)*
- **Contexte :** 40 bénévoles, des photos et des vidéos à faire passer. Elle sait copier une commande, pas réparer un serveur.
- **Cherche :** « envoyer de gros fichiers gratuitement », « alternative à WeTransfer ».
- **Doit savoir vite :** si elle a le droit de s'en servir, combien de temps prend l'installation, ce qu'il faut avoir.
- **La fait partir :** du jargon dès la première ligne, une étape qui suppose de savoir.
- **Lui répondre par :** une image, trois phrases, une commande par situation, et la liste de ce qui peut coincer.

### Karim, graphiste indépendant *(principale)*
- **Contexte :** envoie 5 à 20 Go à ses clients, reçoit leurs fichiers.
- **Cherche :** « lien de téléchargement à mon nom », « recevoir des fichiers de clients ».
- **Doit savoir vite :** reprise après une coupure, mot de passe et date de fin, client sans compte.
- **Le fait partir :** un doute sur l'usage professionnel. Réponse à donner tôt : oui, c'est gratuit pour échanger avec ses clients.

### Élise, administratrice système d'une école *(secondaire)*
- **Contexte :** Docker, un proxy déjà en place, des comptes à gérer pour 300 personnes.
- **Cherche :** « self-hosted file transfer S3 », « WeTransfer alternative Docker », « OIDC ».
- **Doit savoir vite :** ports, données à sauvegarder, mises à jour, base, connexion d'entreprise, limites par profil.
- **La fait partir :** un fonctionnement caché, une promesse de sécurité sans explication.
- **Lui répondre par :** des tableaux, des commandes exactes, les limites connues écrites noir sur blanc.

### Jonas, développeur curieux *(secondaire)*
- **Contexte :** lit le code avant d'installer.
- **Cherche :** « browser encryption file upload », « multipart upload S3 presigned ».
- **Doit savoir vite :** architecture, modèle de confiance, comment lancer les tests, ce que permet la licence.

### Inès, destinataire *(indirecte)*
- Reçoit un lien sur son téléphone. Tout ce qui la concerne est dans l'interface et le [guide d'usage](../fr/using.md).

## Ce qu'on dit, dans l'ordre

1. **Ce que c'est :** « Envoyez et recevez de gros fichiers, depuis votre propre serveur. »
2. **Pour qui et à quel prix :** gratuit pour un usage personnel, une association, une école, et une entreprise pour ses équipes et ses clients.
3. **Pourquoi y croire :** chiffrement dans le navigateur, reprise après une coupure, stockage au choix.
4. **Comment l'avoir :** une commande par situation.
5. **Le reste :** administration, sécurité, licence complète.

## Mots

| Écrire | Plutôt que | Pourquoi |
| --- | --- | --- |
| code source disponible (*source-available*) | open source | La licence interdit certains usages commerciaux : « open source » serait faux |
| votre serveur, chez vous | on-premise, infrastructure | Le mot que tout le monde comprend |
| reprend où il s'est arrêté | résilient, robuste | Un fait, pas une qualité |
| le serveur ne voit pas la clé | sécurité de niveau militaire | Se vérifie dans le code |
| compatible S3 | multi-cloud | Dit exactement ce qui marche |

Pas de superlatif, pas de chiffre sans mesure, pas de comparaison qui dénigre un autre projet.

## Référencement

Une expression se place une seule fois, là où elle répond à une question.

| Endroit | Anglais | Français |
| --- | --- | --- |
| Description du dépôt | Self-hosted WeTransfer alternative: send and receive large files, encrypted in the browser, on S3, Cloudflare R2 or your own disk | Alternative à WeTransfer à installer chez soi |
| Première phrase | send and receive large files | envoyer et recevoir de gros fichiers |
| Paragraphe suivant | self-hosted alternative to WeTransfer | alternative à WeTransfer que l'on installe soi-même |
| Titres des guides | Install with Docker, on a VPS, on a NAS | Installer avec Docker, sur un VPS, sur un NAS |
| Texte des images | décrit l'image | décrit l'image |

Sujets GitHub proposés : `self-hosted`, `file-sharing`, `file-transfer`, `wetransfer-alternative`, `s3`, `cloudflare-r2`, `end-to-end-encryption`, `docker`, `typescript`, `react`.
