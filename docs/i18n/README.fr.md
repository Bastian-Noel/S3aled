<p align="center"><a href="../../README.md">English</a> · <b>Français</b> · <a href="README.es.md">Español</a> · <a href="README.pt.md">Português</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.ru.md">Русский</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.zh-Hans.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h1 align="center"><img src="../assets/fr/banner.svg" alt="S3aled : envoyez et recevez de gros fichiers, depuis votre propre serveur" width="100%"></h1>

<p align="center">
  <img alt="Gratuit pour un usage personnel, une école, une association ou une équipe" src="https://img.shields.io/badge/Particuliers%2C%20%C3%A9coles%2C%20%C3%A9quipes-gratuit-647c60?style=for-the-badge">
  <img alt="Chiffré dans le navigateur" src="https://img.shields.io/badge/Chiffrement-dans%20le%20navigateur-566f9a?style=for-the-badge">
  <img alt="S'installe avec Docker" src="https://img.shields.io/badge/Docker-une%20commande-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3, R2, MinIO ou disque du serveur" src="https://img.shields.io/badge/stockage-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20disque-626b66?style=flat-square">
  <img alt="SQLite ou PostgreSQL" src="https://img.shields.io/badge/base-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="Licence PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/licence-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>Une alternative à WeTransfer, à héberger chez vous.</b><br>Déposez vos fichiers, obtenez un lien. Ils restent sur votre serveur ou dans votre propre stockage S3, et la personne à l'autre bout n'a besoin d'aucun compte.</p>

<p align="center">
  <a href="#installer"><b>Installer</b></a> ·
  <a href="../fr/using.md">Envoyer et recevoir</a> ·
  <a href="../fr/README.md">Documentation</a> ·
  <a href="../fr/settings.md">Réglages</a> ·
  <a href="../fr/security.md">Sécurité</a> ·
  <a href="#licence">Licence</a>
</p>

## Ce qu'il fait

| | |
| --- | --- |
| 📦 **Gros fichiers**<br>Des dossiers entiers, jusqu'à 500 Gio par fichier par défaut. | 🔁 **Reprend après une coupure**<br>Le réseau tombe, l'envoi attend, puis continue. |
| 🔒 **Chiffrement dans le navigateur**<br>Si vous le choisissez, le serveur ne voit jamais la clé. | 📥 **Demandes de fichiers**<br>Demandez des fichiers : on les dépose dans votre espace. |
| 🗄️ **Votre stockage**<br>Disque du serveur, Cloudflare R2, Amazon S3, MinIO, ou plusieurs à la fois. | 👥 **Comptes et limites**<br>Profils, domaines d'e-mail, connexion d'entreprise, double authentification. |
| ⏳ **Des liens maîtrisés**<br>Date de fin, nombre de téléchargements, mot de passe, QR code. | 🌍 **14 langues**<br>Chaque visiteur reçoit celle de son navigateur. |

<p align="center"><img src="../assets/fr/flow.svg" alt="Les fichiers vont droit de votre navigateur à votre stockage, puis à votre destinataire. S3aled ne fait que signer les autorisations." width="100%"></p>

## Près de 150 réglages, rien à programmer

<a href="../fr/settings.md"><img src="../assets/fr/settings-hero.svg" alt="Près de 150 réglages, rien à programmer : Profils, Automatisations, Stockages, Répartition, Accès entreprise, E-mails" width="100%"></a>

Des règles par équipe, des automatisations, des fichiers rangés au bon endroit, la connexion avec le compte de l'entreprise. La liste complète est publique : comparez.

<p align="center"><a href="../fr/settings.md"><b>Voir les réglages</b></a> · <a href="../fr/all-settings.md"><b>La liste complète</b></a></p>

## Installer

<img src="../assets/fr/install.svg" alt="Sur un ordinateur, un serveur loué, un NAS, ou sans Docker" width="100%">

Installez [Docker](https://www.docker.com/products/docker-desktop) et ouvrez-le une fois. Lancez ensuite la commande de votre système :

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

Répondez **1** pour l'essayer sur cet ordinateur. À la fin, un lien apparaît : ouvrez-le pour créer le premier compte. C'est tout.

| Votre situation | Guide |
| --- | --- |
| L'essayer sur mon ordinateur | [Une commande](../fr/install.md#sur-votre-ordinateur) |
| L'ouvrir à d'autres, avec mon domaine | [Serveur](../fr/install.md#sur-un-serveur-avec-votre-domaine) · [Chez moi, sans ouvrir de port](../fr/install.md#chez-vous-par-un-tunnel-cloudflare) |
| J'ai un NAS | [Synology, QNAP et autres](../fr/install.md#sur-un-nas) |
| J'ai déjà un proxy | [Caddy, nginx, Traefik](../fr/install.md#derrière-votre-proxy) |
| Je ne veux pas de Docker | [Windows](../fr/install.md#windows-sans-docker) · [Linux](../fr/install.md#linux-sans-docker) |

## De plus près

<details open>
<summary><b>🔒 Ce que le serveur ne voit jamais</b></summary>
<br>
<img src="../assets/fr/encryption.svg" alt="La clé est créée dans votre navigateur et voyage dans le lien, après le #" width="100%">

Le chiffrement est un choix, fait pour chaque envoi. Sans lui, la personne qui tient le serveur peut lire les fichiers. [De quoi il protège, et de quoi il ne protège pas](../fr/security.md).
</details>

<details>
<summary><b>🔁 Une coupure n'est pas un échec</b></summary>
<br>
<img src="../assets/fr/resume.svg" alt="L'envoi attend quand la connexion est perdue, puis reprend où il s'est arrêté" width="100%">
</details>

<details>
<summary><b>📥 Deux façons de recevoir</b></summary>
<br>
<img src="../assets/fr/receive.svg" alt="Une demande vous apporte des fichiers. Un lien invité permet à une personne sans compte d'en envoyer." width="100%">
</details>

<details>
<summary><b>🗄️ Plusieurs stockages</b></summary>
<br>
<img src="../assets/fr/storage.svg" alt="Quand un stockage est plein, le suivant prend le relais" width="100%">
</details>

<details>
<summary><b>👥 Des limites pour chacun</b></summary>
<br>
<img src="../assets/fr/limits.svg" alt="Le service, le profil, le compte, l'envoi : la limite la plus étroite gagne" width="100%">
</details>

<details>
<summary><b>💾 Des sauvegardes que vous seul pouvez ouvrir</b></summary>
<br>
<img src="../assets/fr/backup.svg" alt="La base est chiffrée chaque jour et copiée vers les stockages que vous cochez" width="100%">
</details>

## Où en est le projet

<img src="../assets/fr/status.svg" alt="Ce qui fonctionne, et ce qui vient ensuite" width="100%">

> [!NOTE]
> S3aled est jeune et fait par une seule personne. Gardez ailleurs une copie des fichiers importants, comme avec tout service.

## Documentation

| Découvrir | Faire tourner | Participer |
| --- | --- | --- |
| [Envoyer et recevoir](../fr/using.md) | [Installer](../fr/install.md) | [Contribuer](../../CONTRIBUTING.md) |
| [Fonctionnement](../fr/how-it-works.md) | [Stockage](../fr/storage.md) · [E-mails](../fr/email.md) | [Développer](../fr/develop.md) |
| [Sécurité](../fr/security.md) | [Comptes](../fr/accounts.md) · [Administration](../fr/admin.md) | [Signaler une faille](../../SECURITY.md) |
| [Questions](../fr/faq.md) | [Mettre à jour et sauvegarder](../fr/maintain.md) | [Changements](../../CHANGELOG.md) |

## Licence

Le code est public (*code source disponible*), sous [PolyForm Noncommercial 1.0.0](../../LICENSE.md) avec des [permissions supplémentaires](../../LICENSE-EXCEPTIONS.md). Ces deux fichiers, en anglais, font foi ; l'image les résume.

<img src="../assets/fr/licence.svg" alt="Gratuit pour un usage personnel, une association, une école, un service public, et une entreprise pour ses équipes et ses clients. Vendre S3aled ou un service basé dessus demande un accord écrit." width="100%">

Pour demander un accord ou une prestation : [Bastian-Noel sur GitHub](https://github.com/Bastian-Noel).
