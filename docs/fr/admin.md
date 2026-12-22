# Administration

Ouvrez `/admin`. Les pages sont en cinq groupes, et `Ctrl K` trouve un réglage par son nom.

| Groupe | Ce qu'on y trouve |
| --- | --- |
| **Suivi** | Vue d'ensemble, statistiques, alertes, demandes de limites, signalements, journal |
| **Personnes** | Comptes, profils, connexion et mots de passe |
| **Stockage** | Stockages, répartition, limites, nettoyage |
| **Service** | Tarification, e-mails, exploitation, application installée |
| **Public** | Identité, pages légales, données personnelles |

## Donner votre visage au site

**Public, Identité** : nom, logo, couleurs, première page. Chacun choisit sa langue, et un thème parmi ceux que vous permettez. Un visiteur reçoit la langue de son navigateur, ou l'anglais si elle n'existe pas.

## Suivre

- **Vue d'ensemble** dit ce qui vous attend aujourd'hui.
- **Statistiques** montre l'activité, les fichiers, les partages et les comptes sur une période. Export en CSV.
- **Alertes** vous prévient à l'écran et par e-mail.

| Famille | Alertes |
| --- | --- |
| Demandes à traiter | Limite, compte, lien signalé, données personnelles |
| Comptes | Créé, supprimé, bientôt expiré, presque plein |
| Sécurité | Nouvel administrateur, trop d'essais de connexion, double authentification coupée, réglage modifié par un autre |
| Stockage et envois | Bientôt plein, plein, injoignable, envois en échec, très gros fichier |
| Service | Sauvegarde, e-mails, connexion d'entreprise, automatisation, mode maintenance |

Un problème se ferme quand il est réglé, une demande quand vous y répondez. Par défaut, seules les demandes et les alertes importantes partent aussi par e-mail.

## Fixer des limites

![Chaque limite dans la précédente](../assets/fr/limits.svg)

À quatre endroits, du plus large au plus précis : le service, le profil, le compte, l'envoi. Le plus précis gagne, sans jamais dépasser celui du dessus.

Chacun peut demander plus, si son profil le permet. Vous répondez dans **Demandes de limites**.

## Compter les coûts (facultatif)

Laissez cela éteint pour un service gratuit. Sinon, **Service, Tarification** compte ce que chaque envoi vous coûte : envoi, stockage dans le temps, téléchargements. Le profil dit ensuite ce que les personnes voient et comment elles sont financées : rien, un budget par mois, ou des crédits que vous donnez.

> [!NOTE]
> Ce sont des estimations pour votre gestion. S3aled n'encaisse rien, et ne remplace pas la facture de votre fournisseur.

## Automatisations

« Quand un stockage est plein à 80 %, prévenir. » Une règle a des conditions et des actions, communes à tous ou propres à un profil. Vous pouvez l'essayer avant de l'activer, sans rien changer.

## Mode maintenance

**Exploitation** ferme le site à tous sauf aux administrateurs, avec votre message. Les envois en cours reprennent ensuite.

---

[Documentation](README.md) · **Suite :** [Mettre à jour et sauvegarder](maintain.md) · [Pages légales](legal.md)
