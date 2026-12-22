# Sécurité

Pour signaler une faille, suivez [SECURITY.md](../../SECURITY.md), jamais un message public.

## Qui peut lire un fichier

| | Non chiffré | Chiffré |
| --- | --- | --- |
| Une personne qui a le lien complet | Oui, avec le mot de passe s'il y en a un | Oui, avec le mot de passe s'il y en a un |
| Qui tient le serveur | **Oui** | Non |
| Le fournisseur du stockage | **Oui** | Non |
| Qui vole une sauvegarde | Non : elle ne contient aucun fichier, et elle est chiffrée | Non |

Le serveur connaît dans tous les cas le nom et la taille des fichiers.

## Chiffrement

- AES-256-GCM, avec une clé neuve par fichier et un vecteur neuf par morceau.
- Pour le propriétaire, cette clé est enveloppée avec RSA-OAEP 3072.
- Pour le lien, elle est enveloppée avec un secret placé après le `#`.
- La clé privée du propriétaire est elle-même chiffrée par une clé tirée du mot de passe, avec PBKDF2 et 600 000 tours.

Tout se passe dans le navigateur, avec sa propre cryptographie (Web Crypto).

## Accès

- Sessions dans des cookies que les scripts ne lisent pas, limitées en durée et en nombre d'appareils.
- Contrôle contre les requêtes falsifiées à chaque changement.
- Liens et codes tirés au hasard ; seule leur empreinte est gardée.
- Les essais répétés sont ralentis.
- Le premier compte demande un code montré seulement sur le serveur.
- Le dernier superadministrateur ne peut pas être retiré.

## Limites à connaître

- **Le serveur donne la page.** Qui en prend le contrôle pourrait changer le code envoyé aux navigateurs. Le chiffrement protège d'un hébergeur curieux ou d'un disque volé, pas de cela.
- **Un mot de passe perdu** ne se retrouve pas pour les fichiers chiffrés. La clé de secours est là pour ça.
- **Chiffrer n'est pas chercher les virus.** Rien ne vérifie le contenu des fichiers.
- **Un lien expiré** ne reprend pas ce qui a déjà été téléchargé.
- **Aucun audit extérieur** n'a encore été fait.

## Pour votre installation

- [ ] Le site est en `https://`
- [ ] Le port de S3aled n'est pas ouvert à internet, seul votre proxy l'est
- [ ] Le bucket est privé, et réservé à S3aled
- [ ] La double authentification est active pour les administrateurs
- [ ] Les sauvegardes sont actives, et la clé est gardée ailleurs
- [ ] Une copie de `secrets.json` et de `.env` est en lieu sûr
- [ ] Vous suivez les nouvelles versions

Avec plusieurs serveurs, ajoutez une limite de requêtes au proxy : celle de S3aled compte par serveur.

---

[Documentation](README.md) · **Suite :** [Questions](faq.md)
