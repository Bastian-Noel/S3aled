<p align="center"><a href="../../README.md">English</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="README.pt.md">Português</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a> · <b>Nederlands</b> · <a href="README.ru.md">Русский</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.zh-Hans.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h1 align="center"><img src="../assets/nl/banner.svg" alt="S3aled: grote bestanden versturen en ontvangen, vanaf je eigen server" width="100%"></h1>

<p align="center">
  <img alt="Gratis voor persoonlijk gebruik, scholen, verenigingen en intern gebruik" src="https://img.shields.io/badge/Priv%C3%A9%2C%20scholen%2C%20teams-gratis-647c60?style=for-the-badge">
  <img alt="Versleuteld in de browser" src="https://img.shields.io/badge/Versleuteling-in%20de%20browser-566f9a?style=for-the-badge">
  <img alt="Installeren met Docker" src="https://img.shields.io/badge/Docker-%C3%A9%C3%A9n%20commando-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3, R2, MinIO of schijf van de server" src="https://img.shields.io/badge/opslag-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20schijf-626b66?style=flat-square">
  <img alt="SQLite of PostgreSQL" src="https://img.shields.io/badge/database-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="Licentie PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/licentie-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>Een alternatief voor WeTransfer dat je zelf host.</b><br>Zet je bestanden neer en krijg een link. Ze blijven op je eigen server of in je eigen S3-opslag, en de persoon aan de andere kant heeft geen account nodig.</p>

<p align="center">
  <a href="#installeren"><b>Installeren</b></a> ·
  <a href="../en/using.md">Versturen en ontvangen</a> ·
  <a href="../en/README.md">Documentatie</a> ·
  <a href="../en/settings.md">Instellingen</a> ·
  <a href="../en/security.md">Beveiliging</a> ·
  <a href="#licentie">Licentie</a>
</p>

## Wat het doet

| | |
| --- | --- |
| 📦 **Grote bestanden**<br>Hele mappen, standaard tot 500 GiB per bestand. | 🔁 **Gaat verder na een onderbreking**<br>Valt het netwerk weg, dan wacht het versturen en gaat het daarna door. |
| 🔒 **Versleuteling in de browser**<br>Als je daarvoor kiest, ziet de server de sleutel nooit. | 📥 **Bestandsverzoeken**<br>Vraag om bestanden: anderen zetten ze in jouw ruimte. |
| 🗄️ **Je eigen opslag**<br>Schijf van de server, Cloudflare R2, Amazon S3, MinIO, of meerdere tegelijk. | 👥 **Accounts en limieten**<br>Profielen, e-maildomeinen, bedrijfslogin, tweestapsverificatie. |
| ⏳ **Links onder controle**<br>Einddatum, aantal downloads, wachtwoord, QR-code. | 🌍 **14 talen**<br>Elke bezoeker krijgt de taal van zijn browser. |

<p align="center"><img src="../assets/nl/flow.svg" alt="Bestanden gaan rechtstreeks van je browser naar je opslag en daarna naar je ontvanger. S3aled ondertekent alleen de toestemmingen." width="100%"></p>

## Bijna 150 instellingen, niets te programmeren

<a href="../en/settings.md"><img src="../assets/nl/settings-hero.svg" alt="Bijna 150 instellingen, niets te programmeren: Profielen, Automatiseringen, Opslaglocaties, Verdeling, Bedrijfslogin, E-mails" width="100%"></a>

Regels per team, automatiseringen, bestanden op de juiste opslag, inloggen met het bedrijfsaccount. De volledige lijst is openbaar: vergelijk maar.

<p align="center"><a href="../en/settings.md"><b>Bekijk de instellingen</b></a> · <a href="../en/all-settings.md"><b>De volledige lijst</b></a></p>

## Installeren

<img src="../assets/nl/install.svg" alt="Op een computer, een gehuurde server, een NAS, of zonder Docker" width="100%">

Installeer [Docker](https://www.docker.com/products/docker-desktop) en open het één keer. Voer daarna de opdracht voor uw systeem uit:

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

Antwoord **1** om het op deze computer te proberen. Aan het einde verschijnt een link: open die om het eerste account aan te maken. Dat is alles.

| Je situatie | Handleiding |
| --- | --- |
| Uitproberen op mijn computer | [Eén commando](../en/install.md#on-your-computer) |
| Openstellen voor anderen, met mijn domein | [Server](../en/install.md#on-a-server-with-your-domain) · [Thuis, zonder een poort te openen](../en/install.md#at-home-through-cloudflare-tunnel) |
| Ik heb een NAS | [Synology, QNAP en andere](../en/install.md#on-a-nas) |
| Ik heb al een proxy | [Caddy, nginx, Traefik](../en/install.md#behind-your-own-proxy) |
| Ik wil geen Docker | [Windows](../en/install.md#windows-without-docker) · [Linux](../en/install.md#linux-without-docker) |

## Van dichterbij

<details open>
<summary><b>🔒 Wat de server nooit ziet</b></summary>
<br>
<img src="../assets/nl/encryption.svg" alt="De sleutel wordt in je browser gemaakt en reist mee in de link, na het #" width="100%">

Versleuteling is een keuze die je per overdracht maakt. Zonder versleuteling kan degene die de server beheert de bestanden lezen. [Waartegen het beschermt en waartegen niet](../en/security.md).
</details>

<details>
<summary><b>🔁 Een onderbreking is geen mislukking</b></summary>
<br>
<img src="../assets/nl/resume.svg" alt="Het versturen wacht als de verbinding wegvalt en gaat dan verder waar het was gebleven" width="100%">
</details>

<details>
<summary><b>📥 Twee manieren om te ontvangen</b></summary>
<br>
<img src="../assets/nl/receive.svg" alt="Met een bestandsverzoek komen bestanden naar je toe. Met een gastlink kan iemand zonder account bestanden versturen." width="100%">
</details>

<details>
<summary><b>🗄️ Meerdere opslaglocaties</b></summary>
<br>
<img src="../assets/nl/storage.svg" alt="Als een opslaglocatie vol is, neemt de volgende het over" width="100%">
</details>

<details>
<summary><b>👥 Limieten voor elke persoon</b></summary>
<br>
<img src="../assets/nl/limits.svg" alt="De dienst, het profiel, het account, de overdracht: de strengste limiet geldt" width="100%">
</details>

<details>
<summary><b>💾 Back-ups die alleen jij kunt openen</b></summary>
<br>
<img src="../assets/nl/backup.svg" alt="De database wordt elke dag versleuteld en gekopieerd naar de opslaglocaties die je aanvinkt" width="100%">
</details>

## Hoe het project ervoor staat

<img src="../assets/nl/status.svg" alt="Wat werkt en wat er nog komt" width="100%">

> [!NOTE]
> S3aled is jong en wordt door één persoon gemaakt. Bewaar ergens anders een kopie van belangrijke bestanden, zoals bij elke dienst.

## Documentatie

De documentatie is beschikbaar in het Engels en het Frans.

| Ontdekken | Beheren | Meedoen |
| --- | --- | --- |
| [Versturen en ontvangen](../en/using.md) | [Installeren](../en/install.md) | [Bijdragen](../../CONTRIBUTING.md) |
| [Hoe het werkt](../en/how-it-works.md) | [Opslag](../en/storage.md) · [E-mail](../en/email.md) | [Ontwikkelen](../en/develop.md) |
| [Beveiliging](../en/security.md) | [Accounts](../en/accounts.md) · [Beheer](../en/admin.md) | [Een lek melden](../../SECURITY.md) |
| [Vragen](../en/faq.md) | [Bijwerken en back-uppen](../en/maintain.md) | [Wijzigingen](../../CHANGELOG.md) |

## Licentie

De code is openbaar (*source-available*), onder [PolyForm Noncommercial 1.0.0](../../LICENSE.md) met [aanvullende toestemmingen](../../LICENSE-EXCEPTIONS.md). Deze twee Engelstalige bestanden zijn bepalend; de afbeelding vat ze samen.

<img src="../assets/nl/licence.svg" alt="Gratis voor persoonlijk gebruik, verenigingen, scholen, openbare diensten, en bedrijven voor hun teams en de uitwisseling met klanten. Voor de verkoop van S3aled of een dienst op basis ervan is een schriftelijke overeenkomst nodig." width="100%">

Om een overeenkomst of dienst aan te vragen: [Bastian-Noel op GitHub](https://github.com/Bastian-Noel).
