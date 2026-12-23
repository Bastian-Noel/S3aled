# Tous les réglages

**148 réglages**, écrits depuis le catalogue de l'application : rien n'est ajouté à la main. S'y ajoutent les règles que vous composez : [automatisations](automations.md), [répartition](storage.md#plusieurs-stockages), [domaines et connexion d'entreprise](accounts.md).

Dans l'application, `Ctrl K` ouvre directement un réglage par son nom.

## Personnes, Profils de comptes, Limites

| Réglage | À quoi il sert |
| --- | --- |
| **Espace de stockage total** | Espace disque alloué aux fichiers actifs de ce profil. |
| **Taille maximale d'un fichier** | Taille maximale autorisée pour un seul fichier téléversé. |
| **Taille maximale d'un envoi** | Volume total cumulé de fichiers dans un même envoi. |
| **Fichiers par envoi** | Nombre maximum de fichiers dans un seul envoi. |
| **Envois simultanés** | Nombre maximum d'envois en cours en même temps pour un compte de ce profil. |
| **Liens de partage actifs** | Nombre maximum de liens de partage actifs simultanément. |
| **Durée maximale d'un lien** | Nombre de jours maximum avant expiration automatique d'un lien de partage. |
| **Téléchargements par lien** | Nombre maximum de téléchargements autorisés par lien. Laissez vide pour illimité, si les téléchargements illimités sont autorisés. |

## Personnes, Profils de comptes, Dépôt

| Réglage | À quoi il sert |
| --- | --- |
| **Mode de filtrage des fichiers** | Mode de filtrage des fichiers téléversés par l’application. |
| **Extensions autorisées** | Extensions acceptées quand le filtrage est sur « Autoriser uniquement la liste ». |
| **Extensions bloquées** | Extensions refusées quand le filtrage est sur « Bloquer uniquement la liste ». |
| **Types MIME autorisés** | Types MIME acceptés quand le filtrage est sur « Autoriser uniquement la liste ». |
| **Types MIME bloqués** | Types MIME refusés quand le filtrage est sur « Bloquer uniquement la liste ». |
| **Chemins relatifs (arborescence)** | Autorise les utilisateurs à conserver la structure des dossiers lors du téléversement. |
| **Politique de chiffrement local** | Politique de chiffrement côté client (AES-256-GCM) avant envoi des fichiers. |
| **Politique d'intégrité** | Politique de vérification d’intégrité des données téléversées. |
| **Algorithme d'intégrité imposé** | Algorithme d’intégrité requis lorsque la politique exige un contrôle d’intégrité. |
| **Forcer le ZIP** | Exige que tous les fichiers d’un transfert soient automatiquement regroupés dans une archive ZIP unique. |
| **Fichiers max dans un ZIP** | Nombre maximal de fichiers pouvant être inclus au sein d’une même archive ZIP. |
| **Téléchargements illimités** | Autorise la création de liens de partage sans limite du nombre de téléchargements. |
| **Longueur max d'un nom de fichier** | Longueur maximale du nom de fichier (en nombre de caractères). |
| **Profondeur max de l'arborescence** | Profondeur maximale des sous-dossiers lors du dépôt d’une arborescence de répertoires. |
| **Envoyer sans contrôle des fichiers** | Autorise à désactiver la vérification des fichiers à l’envoi. |

## Personnes, Profils de comptes, Partage

| Réglage | À quoi il sert |
| --- | --- |
| **Demande de hausse de limite** | Autorise les comptes de ce profil à soumettre des demandes d'augmentation de limite. |
| **Rotation des jetons de partage** | Autorise la rotation du jeton d'un lien de partage existant. |
| **Durée de session de téléchargement** | Durée de validité d’un jeton de session de téléchargement public (en minutes). |
| **Réserver un lien à des adresses e-mail** | Permet de réserver une demande de fichiers ou un lien invité à des adresses choisies. |
| **Envoyer un lien par e-mail** | Permet à l’application d’envoyer elle-même un partage, une demande de fichiers ou un lien invité à ses destinataires, et les accusés de réception. |
| **Demandes de fichiers** | Autorise à créer un lien où d’autres déposent des fichiers, sans compte. |
| **Demandes ouvertes en même temps** | Nombre de demandes de fichiers actives par compte. |
| **Liens d’envoi invité** | Autorise à prêter un envoi à quelqu’un sans compte. |
| **Liens invités ouverts en même temps** | Nombre de liens d’envoi invité actifs par compte. |
| **Forme des liens** | Comment s’écrit la partie personnalisée des nouveaux liens (partages, demandes, liens invités). |

## Personnes, Profils de comptes, Crédits et quotas

| Réglage | À quoi il sert |
| --- | --- |
| **Mode de financement** | Règle le mode financier appliqué aux opérations de ce profil (téléversement, stockage, téléchargement). |
| **Limite mensuelle de dépense** | Plafond de dépense de crédits par mois pour ce profil. Laissez vide pour ne pas fixer de limite mensuelle. |
| **Réservation maximale simultanée** | Montant maximum de crédits réservés simultanément pour les opérations en cours. |
| **Demandes de hausse de limite** | Autorise les demandes d'augmentation de quota via l'interface. |
| **Alertes de consommation** | Active les alertes e-mail de consommation de crédits. |
| **Seuils d'alerte (%)** | Pourcentages de consommation déclenchant une alerte. |

## Personnes, Profils de comptes, Interface

| Réglage | À quoi il sert |
| --- | --- |
| **Ordre de navigation** | Ordre et visibilité des entrées du menu principal pour ce profil. |
| **Glisser-déposer** | Autorise le dépôt de fichiers par glisser-déposer. |
| **Coller depuis le presse-papiers** | Autorise le collage de fichiers (Ctrl+V). |

## Personnes, Profils de comptes, Compte et notifications

| Réglage | À quoi il sert |
| --- | --- |
| **Gestion du mot de passe** | Autorise le changement de mot de passe depuis l’espace personnel et la réinitialisation par e-mail pour ce profil. |
| **Préférences de notifications** | Autorise l'utilisateur à régler ses alertes e-mail. |
| **Modification du fuseau horaire** | Autorise la personnalisation du fuseau horaire d'affichage. |
| **Thèmes autorisés** | Thèmes visuels autorisés pour ce profil. |

## Personnes, Connexion et mots de passe

| Réglage | À quoi il sert |
| --- | --- |
| **Durée maximale de session** | Durée de vie maximale d’une session utilisateur authentifiée (en heures). |
| **Inactivité maximale** | Délai d’inactivité après lequel une session est automatiquement fermée (en minutes). |
| **Sessions par utilisateur** | Nombre maximal de sessions actives simultanées autorisées pour un même compte utilisateur. |
| **Interdire l’identifiant dans le mot de passe** | Refuse les mots de passe contenant l’identifiant ou le nom de l’utilisateur. |
| **Changement imposé à la première connexion** | Oblige chaque nouveau compte à choisir son propre mot de passe. |
| **Changement imposé après réinitialisation** | Oblige l’utilisateur à remplacer un mot de passe réinitialisé par un administrateur. |
| **Fenêtre de comptage des connexions** | Période, en minutes, sur laquelle les tentatives de connexion échouées sont comptées. |
| **Longueur maximale du mot de passe** | Nombre maximal de caractères d’un mot de passe classique. |
| **Tentatives de connexion maximales** | Nombre d’échecs autorisés avant un blocage temporaire. |
| **Longueur minimale du mot de passe** | Nombre minimal de caractères d’un mot de passe classique. |
| **Réinitialisations par heure** | Nombre maximal de demandes de réinitialisation de mot de passe par heure. |
| **Validité du lien de réinitialisation** | Durée, en minutes, pendant laquelle un lien de réinitialisation reste utilisable. |
| **Mode d'authentification par mot de passe** | Exigences du format des mots de passe autorisés sur la plateforme. |
| **Mots par défaut (phrase de passe)** | Nombre de mots proposés par le générateur de phrases de passe. |
| **Dictionnaires de phrases de passe** | Langues de mots utilisées par le générateur. |
| **Longueur maximale (phrase de passe)** | Nombre maximal de caractères d’une phrase générée. |
| **Mots maximum (phrase de passe)** | Nombre maximal de mots que l’utilisateur peut demander. |
| **Longueur minimale (phrase de passe)** | Nombre minimal de caractères d’une phrase générée. |
| **Mots minimum (phrase de passe)** | Nombre minimal de mots d’une phrase générée. |
| **Séparateur de mots** | Caractère(s) placé(s) entre les mots d’une phrase de passe (1 à 4). |
| **Exiger une minuscule** | Le mot de passe doit contenir au moins une lettre minuscule (a-z). |
| **Exiger un chiffre** | Le mot de passe doit contenir au moins un chiffre (0-9). |
| **Exiger un symbole** | Le mot de passe doit contenir au moins un caractère spécial (!@#…). |
| **Exiger une majuscule** | Le mot de passe doit contenir au moins une lettre majuscule (A-Z). |
| **Comportement au plafond de sessions** | Comportement adopté lorsque le nombre maximal de sessions d’un utilisateur est atteint. |

## Stockage, Nettoyage

| Réglage | À quoi il sert |
| --- | --- |
| **Oubli des détails d’un partage** | Jours après la fin d’un partage avant d’effacer noms de fichiers et métadonnées. |
| **Suppression de l’historique** | Jours après l’oubli des détails avant de supprimer totalement la trace du partage. |
| **Fichiers reçus après la fin d’une demande** | Jours pendant lesquels les fichiers reçus restent téléchargeables une fois la demande expirée. |
| **Liens de réception terminés** | Jours pendant lesquels une demande expirée ou un lien invité utilisé, révoqué ou expiré reste dans la liste. |
| **Données techniques** | Jours de conservation des sessions fermées, envois terminés, devis, réservations closes et e-mails envoyés. |
| **Nettoyage des orphelins** | Supprime les objets du stockage qui ne correspondent plus à aucun fichier. |
| **Fréquence du nettoyage** | Intervalle, en minutes, entre deux recherches d’objets orphelins. |

## Service, Tarification

| Réglage | À quoi il sert |
| --- | --- |
| **Mode d'affichage** | Choisissez comment les montants apparaissent dans l'application. |
| **Devise** | La devise dans laquelle tous les prix sont saisis et calculés. |
| **Opérations d’écriture (par million)** | Coût de 1 million d’opérations de classe A (PUT, multipart) chez le fournisseur S3. |
| **Opérations de lecture (par million)** | Coût de 1 million d’opérations de classe B (GET). |
| **Remises par volume de téléchargement** | Réductions appliquées selon le nombre de téléchargements prévus. |
| **Téléchargement par Gio** | Coût de sortie de 1 Gio téléchargé. |
| **Remboursement en cas de suppression anticipée** | Rembourse la part de stockage non utilisée quand un partage est supprimé avant son échéance. |
| **Taux de remboursement** | Part du stockage restant remboursée, en points de base (10 000 = 100 %). |
| **Frais fixes par envoi** | Montant ajouté à chaque partage, quelle que soit sa taille. |
| **Facturation minimale** | Montant plancher d’un partage. |
| **Remboursement minimal** | En dessous de ce montant, aucun remboursement n’est émis. |
| **Valeur d’un jeton** | Ce que vaut un jeton dans la devise choisie. Exemple : 0,01 € → 100 jetons pour 1 €. |
| **Réserve pour lien de dépôt illimité** | Nombre d’envois réservés d’avance pour un lien de dépôt sans limite d’utilisations. |
| **Stockage par Gio et par mois** | Coût de conservation de 1 Gio pendant 30 jours. |
| **Nom du jeton** | Nom affiché de l’unité de crédit (ex. « crédits »). |
| **Symbole du jeton** | Symbole court affiché après les montants (ex. « cr »). |
| **Téléchargements estimés si illimité** | Nombre de téléchargements supposé pour estimer un lien sans limite. |
| **Envoi par Gio** | Coût d’entrée de 1 Gio envoyé. |

## Service, E-mails

| Réglage | À quoi il sert |
| --- | --- |
| **Envoi d’e-mails** | Active ou désactive le service d’envoi d’e-mails (réinitialisation de mots de passe, notifications). |
| **Adresse d’expédition** | Adresse e-mail utilisée comme expéditeur des notifications. |
| **Délai de connexion SMTP** | Temps d’attente maximal, en millisecondes, pour joindre le serveur SMTP. |
| **Nom d’expéditeur** | Nom affiché à côté de l’adresse d’expédition. |
| **Serveur SMTP** | Adresse du serveur SMTP sortant (nom d’hôte ou IP). |
| **Connexions SMTP simultanées** | Nombre maximal de connexions ouvertes en même temps vers le serveur SMTP. |
| **Mot de passe SMTP** | Secret d’authentification auprès du serveur SMTP. |
| **Réutiliser les connexions** | Garde des connexions SMTP ouvertes pour envoyer plusieurs messages à la suite. |
| **Port SMTP** | Port du serveur d’envoi (587 STARTTLS, 465 TLS, 25 non chiffré). |
| **TLS dès la connexion** | Ouvre directement une connexion chiffrée (port 465). |
| **Identifiant SMTP** | Nom d’utilisateur pour l’authentification SMTP. |

## Service, Exploitation

| Réglage | À quoi il sert |
| --- | --- |
| **Durée d’utilisation d’un passe invité** | Temps, en minutes, dont dispose un invité pour déposer ses fichiers après avoir réclamé son passe. |
| **Téléchargements simultanés par lien** | Nombre de téléchargements pouvant être en cours en même temps sur un même lien. |
| **Validité d’une session d’envoi** | Durée, en heures, pendant laquelle un envoi interrompu peut être repris. |
| **Conservation du journal d’audit** | Nombre de jours pendant lesquels les événements d’audit sont conservés. |
| **Fréquence de maintenance** | Intervalle, en minutes, entre deux passes de nettoyage automatique. |
| **Message de maintenance** | Texte affiché aux utilisateurs pendant le mode maintenance (500 caractères max). |
| **Mode maintenance** | Bloque toutes les actions modifiantes des utilisateurs et affiche le message de maintenance. |
| **Taille des lots de notifications** | Nombre de notifications envoyées par passe de traitement. |
| **Actions publiques par minute** | Nombre d’actions par minute et par adresse IP sur les liens publics. |
| **Téléchargements lancés par minute** | Nombre de téléchargements qu’une même adresse IP peut lancer par minute. |
| **Envoi de fichiers** | Permet d’envoyer des fichiers vers le service. |
| **Création de partages** | Permet de créer un lien de partage après un envoi. |
| **Téléchargement par lien** | Permet d’ouvrir un partage et de télécharger ses fichiers. |
| **Création de demandes de fichiers** | Permet de créer un lien où d’autres déposent des fichiers. |
| **Dépôt dans une demande** | Permet à un visiteur de déposer dans une demande déjà envoyée. |
| **Création de liens invités** | Permet de prêter un envoi à quelqu’un sans compte. |
| **Envoi par lien invité** | Permet à un invité d’utiliser un lien déjà donné. |

## Service, Application installée

| Réglage | À quoi il sert |
| --- | --- |
| **Support PWA** | Active le support de l’application Web progressive (PWA) installable sur appareil mobile ou ordinateur. |
| **Nom de l’application installée** | Nom complet affiché lors de l’installation et dans le lanceur. |
| **Couleur de fond au lancement** | Couleur de l’écran de démarrage de l’application installée. |
| **Description de l’application** | Texte présenté par le navigateur lors de la proposition d’installation. |
| **Mode d'affichage PWA** | Aspect visuel de l'application lorsqu'elle est installée sur un appareil. |
| **Source de l'icône PWA** | Origine de l'icône affichée sur l'écran d'accueil lors de l'installation. |
| **Icône de l’application** | Adresse de l’icône carrée utilisée lors de l’installation. |
| **Proposer l’installation** | Affiche un bouton « Installer » quand le navigateur le permet. |
| **Interface hors connexion** | Met en cache l’interface pour l’ouvrir sans réseau. |
| **Orientation de l'application PWA** | Verrouillage de l'orientation de l'écran lors de l'utilisation de la PWA. |
| **Nom court** | Nom affiché sous l’icône sur l’écran d’accueil. |
| **Couleur de la barre système** | Couleur de la barre d’état et de la barre de titre de l’application installée. |

## Public, Identité

| Réglage | À quoi il sert |
| --- | --- |
| **Nom de l’application** | Nom public de l’application affiché dans l’en-tête, les e-mails et les métadonnées de la plateforme. |
| **Thème par défaut** | Thème graphique appliqué par défaut aux nouveaux utilisateurs et aux visiteurs anonymes. |
| **Logo** | Image du logo d’entreprise affichée dans la barre de navigation et sur les pages publiques. |
| **Favicon** | Icône de favori affichée dans les onglets des navigateurs web. |

## Paramètres (chacun pour soi)

| Réglage | À quoi il sert |
| --- | --- |
| **Nom affiché** | Nom visible par les destinataires de vos partages. |
| **Adresse e-mail** | Adresse utilisée pour les notifications et la réinitialisation du mot de passe. |
| **Langue** | Langue de l’interface et des e-mails. |
| **Thème** | Apparence de l’interface. |
| **Fuseau horaire** | Fuseau utilisé pour afficher dates et échéances. |
| **Notification après dépôt** | Vous prévient par e-mail quand quelqu’un dépose des fichiers dans vos demandes. |
| **Notification après téléchargement** | Vous prévient par e-mail quand un destinataire télécharge vos fichiers. |
| **Modifier le mot de passe** | Remplace votre mot de passe actuel. |

---

[Documentation](README.md) · **Suite :** [Réglages](settings.md) · [Automatisations](automations.md)
