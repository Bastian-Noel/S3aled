# Questions

## Avant d'installer

**Est-ce gratuit ?** Oui, pour vous, une association, une école, un service public, et une entreprise pour ses équipes et ses échanges avec ses clients. Le vendre, ou vendre un service basé dessus, demande un accord. Voir la [licence](../../LICENSE-EXCEPTIONS.md).

**Est-ce open source ?** Le code est public et vous pouvez le modifier, mais certains usages commerciaux demandent un accord. Le mot juste est *code source disponible*.

**Le destinataire a-t-il besoin d'un compte ?** Non. Une personne qui vous envoie des fichiers par une demande non plus.

**Quelle taille de fichier ?** Le plafond par défaut est de 500 Gio. En pratique, c'est votre stockage qui décide.

**Mon ordinateur doit-il rester allumé ?** La machine qui fait tourner S3aled, oui. Pour un service ouvert en permanence, prenez un petit serveur ou un NAS.

**Quelle machine ?** Avec S3 ou R2, une très petite, puisque les fichiers ne la traversent pas. Avec son propre disque, prévoyez la place des fichiers.

**Quelles langues ?** Anglais, français, espagnol, portugais, allemand, italien, néerlandais, russe, grec, hindi, bengali, indonésien, chinois simplifié et japonais. L'anglais, le français et l'espagnol ont été vérifiés à l'écran ; les autres en sont traduits, et [les corrections sont bienvenues](../../CONTRIBUTING.md).

## Quelque chose ne marche pas

**J'ai perdu le code d'installation.** Redémarrez S3aled : un nouveau est dans le [journal](install.md#retrouver-le-code-dinstallation).

**J'ai perdu le mot de passe administrateur.** Un autre superadministrateur peut en donner un nouveau, et le lien « mot de passe oublié » aussi si les e-mails sont en place. Il n'y a pas d'autre entrée : nommez deux superadministrateurs.

**L'envoi échoue aussitôt.** Avec S3 ou R2, c'est presque toujours la [règle CORS](storage.md#autoriser-le-site-cors) : l'adresse doit être exactement la vôtre. Sinon, comparez `PUBLIC_URL` et l'adresse du navigateur.

**L'envoi s'arrête vers 100 Mo.** Un proxy limite les requêtes. Avec nginx : `client_max_body_size 0`. Cloudflare a sa propre limite : utilisez R2.

**« Le chiffrement n'est pas disponible ».** Le site n'est pas en `https://`. Les navigateurs ne permettent le chiffrement que là, et sur `localhost`.

**Le lien s'ouvre, mais le fichier est illisible.** La fin du lien, après le `#`, a été coupée à la copie. Renvoyez-le en entier.

**Les e-mails n'arrivent pas.** Envoyez un test dans **E-mails** et lisez la réponse. Vérifiez ensuite SPF, DKIM et les indésirables.

**Un réglage est verrouillé.** Il vient de `.env`. **Mettre ma valeur** le remplace.

**La page montre encore l'ancienne version.** Rechargez-la une fois.

## Obtenir de l'aide

Regardez le journal, puis [ouvrez un ticket](https://github.com/Bastian-Noel/S3aled/issues) avec votre version, votre type d'installation et le message. Ne publiez jamais un mot de passe, une clé ou un lien complet.

---

[Documentation](README.md)
