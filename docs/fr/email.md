# E-mails

S3aled marche sans e-mail : les liens se copient, ou se montrent en QR code. Avec, vous pouvez aussi envoyer un lien, recevoir des alertes, inviter des personnes et les laisser refaire leur mot de passe.

## Le mettre en place

**Administration, Service, E-mails** : choisissez votre fournisseur, ou « autre », puis collez ce qu'il vous donne.

| À remplir | Exemple |
| --- | --- |
| Serveur et port | `smtp.example.com`, `587` |
| Identifiant et mot de passe | ceux du **SMTP**, souvent différents de ceux de votre compte |
| Expéditeur | `fichiers@example.com`, une adresse permise par votre fournisseur |

Envoyez-vous ensuite un test. La page dit ce que le serveur a répondu.

La même chose peut s'écrire dans `.env` ; la page l'affiche alors verrouillée :

```ini
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=…
SMTP_PASS=…
SMTP_FROM=fichiers@example.com
```

> [!TIP]
> Dans un fichier `compose` de Docker, `$$` vaut un seul `$`. Si vous copiez un mot de passe depuis là, n'en écrivez qu'un.

## Éviter les indésirables

Ajoutez à votre domaine les lignes données par votre fournisseur :

- **SPF** et **DKIM** prouvent que le message vient de vous.
- **DMARC**, nom `_dmarc`, type TXT, par exemple `v=DMARC1; p=none; rua=mailto:vous@example.com`.

## Les messages

Chaque message se réécrit, avec un aperçu. Un message que vous n'avez pas touché part dans la langue de son lecteur. Un message réécrit part tel quel.

## Envoyer un lien par e-mail

Avant l'envoi, **Destinataire** ajoute un message, envoie le lien et peut demander un accusé au téléchargement. Limites : 20 adresses par lien, 100 e-mails par jour et par compte.

Pour un envoi chiffré, l'e-mail ne contient pas la clé, que le serveur n'a pas. Copiez le lien complet et donnez-le vous-même.

---

[Documentation](README.md) · **Suite :** [Comptes](accounts.md) · [Administration](admin.md)
