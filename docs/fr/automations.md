# Automatisations

<img src="../assets/fr/settings-automations.svg" alt="Quand le stockage utilisé atteint 80 %, une alerte part au compte" width="100%">

**Personnes, Profils de comptes, Automatisations.** Une règle dit : **quand** ceci arrive, **alors** fais cela, pour chaque compte du profil.

Partez d'un modèle prêt : solde mensuel, recharge si solde bas, alerte de quota, e-mail de bienvenue, trop de liens actifs. Ou d'une règle vide.

## Quand

Plusieurs conditions se combinent avec **et** ou **ou**.

| Type | Choix | La règle agit |
| --- | --- | --- |
| **Calendrier** | Chaque jour, semaine, mois, trimestre, semestre, année | Une fois par période |
| **Événement** | Compte créé, envoi terminé, partage créé, révoqué ou expiré, téléchargement terminé, crédits ajustés, mot de passe modifié | À chaque fois, au passage de maintenance suivant |
| **Seuil** | Solde, montant réservé, stockage utilisé, part du quota, envois en cours, liens actifs | Quand le seuil est franchi, puis attend qu'il soit repassé |

## Alors

Les actions se font dans l'ordre.

| Action | Effet |
| --- | --- |
| **Ajouter au portefeuille** | Ajoute un montant fixe ou calculé |
| **Ramener le solde à…** | Fixe le solde, sans toucher à ce qui est réservé |
| **Envoyer une alerte** | Prévient le compte |
| **Envoyer un e-mail** | Envoie votre message. Il faut un [service d'e-mail](email.md) et une adresse sur le compte |

## Écrire un message

Ces mots se remplacent tout seuls :

`{{user.name}}` `{{user.username}}` `{{user.email}}` `{{wallet.balance}}` `{{wallet.available}}` `{{period.customer_charge}}` `{{storage.used_gib}}` `{{storage.percent}}`

## Calculer un montant

Opérateurs `+ − × ÷ %` et parenthèses, fonctions `min` `max` `round` `floor` `ceil` `abs`, et ces valeurs :

`wallet.balance` `wallet.available` `wallet.held` `period.customer_charge` `budget.limit` `budget.remaining` `storage.used_gib` `storage.percent`

Exemple, 10 % du solde, 10 au plus, et 10 de plus :

```text
min(wallet.balance * 10%, 10) + 10
```

## Essayer, puis suivre

- **Simuler** montre les comptes touchés maintenant. Rien n'est exécuté.
- **Dernières exécutions** montre ce qui a été fait.
- Un échec est réessayé. Après cinq, la règle s'arrête pour ce compte et vous le dit ; **Réessayer** la relance.

## Règles communes

Une règle du profil **Par défaut** vaut pour tous les profils. Chacun peut la couper ou l'adapter. Seuls les versements d'argent se règlent dans chaque profil.

---

[Documentation](README.md) · **Suite :** [Réglages](settings.md) · [E-mails](email.md)
