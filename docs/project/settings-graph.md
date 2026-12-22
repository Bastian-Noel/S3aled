# Graphe des paramètres

Généré par `node scripts/settings-graph.mjs` : ne pas modifier à la main. Le graphe à explorer est dans [settings-graph.html](settings-graph.html), à ouvrir dans un navigateur.

Il relie 24 écrans de réglage, 166 réglages, 32 règles du serveur et 13 pages, par 470 liens.

## Problèmes trouvés (0)

Aucun : chaque réglage a un écran, un effet et une règle.

## Valeurs sans écran, gardées volontairement (12)

| Valeur | Raison |
|---|---|
| `featureFlags.financialSystemV2Enforcement` | Bloque l’envoi d’un compte prépayé à zéro. À décider avec les modèles de tarification. |
| `uploadPolicy.requireCostEstimateForAccountUploads` | Protection interne : un envoi payant passe toujours par un devis. |
| `userCustomization.allowedLocales` | Toutes les langues sont proposées. Une liste plus courte s’écrit dans le fichier de configuration. |
| `userCustomization.allowCompactTables` | Affichage compact retiré de l’interface. Valeurs gardées pour les bases existantes. |
| `interfacePolicy.allowUserTableDensityChoice` | Affichage compact retiré de l’interface. Valeurs gardées pour les bases existantes. |
| `limits.canUseEncryption` | Fait double emploi avec « Politique de chiffrement local » (Interdit). Toujours à Oui. |
| `limits.canUseUnlimitedDownloads` | Fait double emploi avec « Téléchargements illimités ». Toujours à Oui. |
| `limits.canChangePassword` | Fait double emploi avec « Gestion du mot de passe ». Toujours à Oui. |
| `preferences.compactTables` | Affichage compact retiré de l’interface. Valeurs gardées pour les bases existantes. |
| `defaultFinancialProfile.enforcementMode` | Fixé par le mode de financement. À décider avec les modèles de tarification. |
| `defaultFinancialProfile.unlimitedUsagePolicy` | Fixé par le mode de financement. À décider avec les modèles de tarification. |
| `defaultFinancialProfile.providerCostVisibility` | Fixé par le mode de financement. À décider avec les modèles de tarification. |

## Contraintes entre réglages (34)

| Ce réglage | agit ainsi | sur celui-ci |
|---|---|---|
| Espace de stockage total | plafonne | Taille maximale d'un envoi |
| Taille maximale d'un envoi | plafonne | Taille maximale d'un fichier |
| Demandes de fichiers | affiche | Demandes ouvertes en même temps |
| Liens d’envoi invité | affiche | Liens invités ouverts en même temps |
| Mode de filtrage des fichiers | affiche | Extensions autorisées |
| Mode de filtrage des fichiers | affiche | Extensions bloquées |
| Mode de filtrage des fichiers | affiche | Types MIME autorisés |
| Mode de filtrage des fichiers | affiche | Types MIME bloqués |
| Politique d'intégrité | annule si obligatoire | Envoyer sans contrôle des fichiers |
| Politique d'intégrité | affiche | Algorithme d'intégrité imposé |
| Forcer le ZIP | affiche | Fichiers max dans un ZIP |
| Téléchargements illimités | affiche | Téléchargements par lien |
| Préférences de notifications | autorise | Notification après dépôt |
| Préférences de notifications | autorise | Notification après téléchargement |
| Thèmes autorisés | autorise | Thème |
| Modification du fuseau horaire | autorise | Fuseau horaire |
| Envoi d’e-mails | nécessaire à | Réserver un lien à des adresses e-mail |
| Envoi d’e-mails | nécessaire à | Envoyer un lien par e-mail |
| Envoi d’e-mails | nécessaire à | Alertes de consommation |
| Alertes de consommation | affiche | Seuils d'alerte (%) |
| Demandes de hausse de limite | nécessaire à | Demande de hausse de limite |
| Création de demandes de fichiers | plafonne | Demandes de fichiers |
| Création de liens invités | plafonne | Liens d’envoi invité |
| Mode d'affichage | affiche | Nom du jeton |
| Mode d'affichage | affiche | Symbole du jeton |
| Mode d'affichage | affiche | Valeur d’un jeton |
| Mode d'authentification par mot de passe | affiche | Mots minimum (phrase de passe) |
| Source de l'icône PWA | affiche | Icône de l’application |
| Votre pays | propose une mise à jour de | Textes et publication |
| Pays de vos utilisateurs | propose une mise à jour de | Textes et publication |
| Pays de vos utilisateurs | avertit si trop long | Délai de réponse aux demandes |
| Envoi d’e-mails | nécessaire à | Demandes sur les données |
| E-mail de contact | remplace si vide | Destinataires des alertes |
| Envoi d’e-mails | nécessaire à | Alertes par e-mail |
