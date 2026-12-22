# Comptes

**Administration, Personnes** réunit les comptes, leurs profils et leur façon de se connecter.

## Rôles et profils

| | Décide |
| --- | --- |
| **Rôle** | Ce qu'une personne peut gérer : *utilisateur*, *administrateur* avec les droits choisis, *superadministrateur* avec tous |
| **Profil** | Ce qu'une personne peut faire : tailles, place, durée des liens, fonctions, prix |

Donnez un profil plutôt que des réglages séparés : changer le profil change alors tout le monde.

Les limites vont du service au profil, puis au compte. Un profil ne dépasse jamais le service.

## Créer des comptes

- **Un par un** : **Nouveau compte**. Le premier mot de passe est remplacé à la première connexion.
- **Par domaine d'e-mail** : toute personne avec une adresse en `@example.com` crée son compte.
- **Par la connexion d'entreprise** : le compte apparaît à la première connexion.

### Par domaine

1. **Comptes, Domaines** : ajoutez `example.com`.
2. Copiez la ligne TXT là où vous gérez le domaine, puis **Vérifier**. Sans cette preuve, chaque compte attend votre accord.
3. Choisissez : créé tout de suite, soumis à votre accord, sur invitation, ou refusé. Et le profil donné.
4. Essayez une adresse dans le testeur : il dit quelle règle s'applique.

### Connexion d'entreprise (OpenID Connect)

Microsoft Entra, Google, Okta, Keycloak et d'autres.

1. **Comptes, Connexion OIDC** : ajoutez un connecteur.
2. Chez votre fournisseur, créez une application *web* avec l'adresse de retour affichée. Collez son identifiant et son secret.
3. **Tester**, puis choisissez le connecteur dans le domaine.

Un compte existant se relie une seule fois, avec son mot de passe. Une exception peut donner un autre profil à un groupe.

> [!IMPORTANT]
> Avant de la rendre obligatoire, choisissez un **compte de secours**. Il garde son mot de passe, et vous laisse entrer si votre fournisseur tombe en panne.

## Double authentification

Chacun l'active dans **Paramètres, Mot de passe**, avec une application comme Aegis ou Google Authenticator. Un administrateur peut la retirer si le téléphone est perdu.

## Mots de passe et fichiers chiffrés

Le mot de passe ouvre aussi les fichiers chiffrés, dans le navigateur. Le serveur ne peut pas le faire à sa place.

- **Mot de passe connu, puis changé** : rien n'est perdu.
- **Mot de passe oublié** : le compte s'ouvre à nouveau, mais les fichiers chiffrés demandent l'ancien mot de passe ou la **clé de secours**.

Demandez à chacun de garder sa clé de secours en lieu sûr.

---

[Documentation](README.md) · **Suite :** [Administration](admin.md) · [Utiliser](using.md)
