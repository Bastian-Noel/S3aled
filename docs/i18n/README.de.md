<p align="center"><a href="../../README.md">English</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="README.pt.md">Português</a> · <b>Deutsch</b> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.ru.md">Русский</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.zh-Hans.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h1 align="center"><img src="../assets/de/banner.svg" alt="S3aled: große Dateien senden und empfangen, vom eigenen Server aus" width="100%"></h1>

<p align="center">
  <img alt="Kostenlos für private Nutzung, Schulen, Vereine und den internen Gebrauch" src="https://img.shields.io/badge/Privat%2C%20Schulen%2C%20Teams-kostenlos-647c60?style=for-the-badge">
  <img alt="Im Browser verschlüsselt" src="https://img.shields.io/badge/Verschl%C3%BCsselung-im%20Browser-566f9a?style=for-the-badge">
  <img alt="Installation mit Docker" src="https://img.shields.io/badge/Docker-ein%20Befehl-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3, R2, MinIO oder Serverfestplatte" src="https://img.shields.io/badge/Speicher-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20Festplatte-626b66?style=flat-square">
  <img alt="SQLite oder PostgreSQL" src="https://img.shields.io/badge/Datenbank-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="Lizenz PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/Lizenz-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>Eine selbst gehostete Alternative zu WeTransfer.</b><br>Dateien ablegen, Link erhalten. Die Dateien bleiben auf Ihrem Server oder in Ihrem eigenen S3-Speicher, und die Person am anderen Ende braucht kein Konto.</p>

<p align="center">
  <a href="#installation"><b>Installation</b></a> ·
  <a href="../en/using.md">Senden und empfangen</a> ·
  <a href="../en/README.md">Dokumentation</a> ·
  <a href="../en/settings.md">Einstellungen</a> ·
  <a href="../en/security.md">Sicherheit</a> ·
  <a href="#lizenz">Lizenz</a>
</p>

## Was es kann

| | |
| --- | --- |
| 📦 **Große Dateien**<br>Ganze Ordner, standardmäßig bis zu 500 GiB pro Datei. | 🔁 **Geht nach einem Abbruch weiter**<br>Fällt das Netz aus, wartet die Übertragung und läuft dann weiter. |
| 🔒 **Verschlüsselung im Browser**<br>Wenn Sie sie wählen, sieht der Server den Schlüssel nie. | 📥 **Dateianfragen**<br>Fordern Sie Dateien an: Andere legen sie in Ihrem Bereich ab. |
| 🗄️ **Ihr Speicher**<br>Serverfestplatte, Cloudflare R2, Amazon S3, MinIO oder mehrere gleichzeitig. | 👥 **Konten und Limits**<br>Profile, E-Mail-Domains, Firmenanmeldung, Zwei-Faktor-Authentifizierung. |
| ⏳ **Links unter Kontrolle**<br>Ablaufdatum, Anzahl der Downloads, Passwort, QR-Code. | 🌍 **14 Sprachen**<br>Alle Besucher sehen die Sprache ihres Browsers. |

<p align="center"><img src="../assets/de/flow.svg" alt="Die Dateien gehen direkt von Ihrem Browser in Ihren Speicher und dann an Ihren Empfänger. S3aled signiert nur die Berechtigungen." width="100%"></p>

## Fast 150 Einstellungen, nichts zu programmieren

<a href="../en/settings.md"><img src="../assets/de/settings-hero.svg" alt="Fast 150 Einstellungen, nichts zu programmieren: Profile, Automatisierungen, Speicher, Verteilung, Firmenanmeldung, E-Mails" width="100%"></a>

Regeln für jedes Team, Automatisierungen, Dateien am richtigen Speicherort, Anmeldung mit dem Firmenkonto. Die vollständige Liste ist öffentlich: Vergleichen Sie.

<p align="center"><a href="../en/settings.md"><b>Einstellungen ansehen</b></a> · <a href="../en/all-settings.md"><b>Die vollständige Liste</b></a></p>

## Installation

<img src="../assets/de/install.svg" alt="Auf einem Computer, einem gemieteten Server, einem NAS oder ohne Docker" width="100%">

Installieren Sie [Docker](https://www.docker.com/products/docker-desktop) und öffnen Sie es einmal. Führen Sie dann den Befehl für Ihr System aus:

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

Antworten Sie mit **1**, um es auf diesem Computer auszuprobieren. Am Ende erscheint ein Link: Öffnen Sie ihn, um das erste Konto anzulegen. Das ist alles.

| Ihre Situation | Anleitung |
| --- | --- |
| Auf meinem Computer ausprobieren | [Ein Befehl](../en/install.md#on-your-computer) |
| Für andere öffnen, mit meiner Domain | [Server](../en/install.md#on-a-server-with-your-domain) · [Zu Hause, ohne einen Port zu öffnen](../en/install.md#at-home-through-cloudflare-tunnel) |
| Ich habe ein NAS | [Synology, QNAP und andere](../en/install.md#on-a-nas) |
| Ich habe schon einen Proxy | [Caddy, nginx, Traefik](../en/install.md#behind-your-own-proxy) |
| Ich möchte kein Docker | [Windows](../en/install.md#windows-without-docker) · [Linux](../en/install.md#linux-without-docker) |

## Genauer hingesehen

<details open>
<summary><b>🔒 Was der Server nie sieht</b></summary>
<br>
<img src="../assets/de/encryption.svg" alt="Der Schlüssel entsteht in Ihrem Browser und reist im Link mit, hinter dem #" width="100%">

Die Verschlüsselung ist eine Wahl, die Sie bei jeder Übertragung treffen. Ohne sie kann die Person, die den Server betreibt, die Dateien lesen. [Wovor sie schützt und wovor nicht](../en/security.md).
</details>

<details>
<summary><b>🔁 Ein Abbruch ist kein Fehlschlag</b></summary>
<br>
<img src="../assets/de/resume.svg" alt="Die Übertragung wartet, wenn die Verbindung abbricht, und geht dann an derselben Stelle weiter" width="100%">
</details>

<details>
<summary><b>📥 Zwei Wege zum Empfangen</b></summary>
<br>
<img src="../assets/de/receive.svg" alt="Eine Dateianfrage bringt Dateien zu Ihnen. Mit einem Gastlink kann jemand ohne Konto Dateien senden." width="100%">
</details>

<details>
<summary><b>🗄️ Mehrere Speicher</b></summary>
<br>
<img src="../assets/de/storage.svg" alt="Ist ein Speicher voll, übernimmt der nächste" width="100%">
</details>

<details>
<summary><b>👥 Limits für jede Person</b></summary>
<br>
<img src="../assets/de/limits.svg" alt="Der Dienst, das Profil, das Konto, die Übertragung: Das engste Limit gilt" width="100%">
</details>

<details>
<summary><b>💾 Backups, die nur Sie öffnen können</b></summary>
<br>
<img src="../assets/de/backup.svg" alt="Die Datenbank wird jeden Tag verschlüsselt und in die Speicher kopiert, die Sie ankreuzen" width="100%">
</details>

## Stand des Projekts

<img src="../assets/de/status.svg" alt="Was funktioniert und was als Nächstes kommt" width="100%">

> [!NOTE]
> S3aled ist jung und wird von einer einzigen Person entwickelt. Bewahren Sie eine Kopie wichtiger Dateien an einem anderen Ort auf, wie bei jedem Dienst.

## Dokumentation

Die Dokumentation gibt es auf Englisch und Französisch.

| Entdecken | Betreiben | Mitmachen |
| --- | --- | --- |
| [Senden und empfangen](../en/using.md) | [Installation](../en/install.md) | [Beitragen](../../CONTRIBUTING.md) |
| [So funktioniert es](../en/how-it-works.md) | [Speicher](../en/storage.md) · [E-Mail](../en/email.md) | [Entwickeln](../en/develop.md) |
| [Sicherheit](../en/security.md) | [Konten](../en/accounts.md) · [Verwaltung](../en/admin.md) | [Sicherheitslücke melden](../../SECURITY.md) |
| [Fragen](../en/faq.md) | [Aktualisieren und sichern](../en/maintain.md) | [Änderungsprotokoll](../../CHANGELOG.md) |

## Lizenz

Der Code ist öffentlich (*source-available*) und steht unter [PolyForm Noncommercial 1.0.0](../../LICENSE.md) mit [zusätzlichen Erlaubnissen](../../LICENSE-EXCEPTIONS.md). Maßgeblich sind diese beiden englischen Dateien; das Bild fasst sie zusammen.

<img src="../assets/de/licence.svg" alt="Kostenlos für private Nutzung, Vereine, Schulen, öffentliche Einrichtungen sowie für Unternehmen für ihre Teams und den Austausch mit Kunden. Wer S3aled oder einen darauf beruhenden Dienst verkaufen will, braucht eine schriftliche Vereinbarung." width="100%">

Um eine Vereinbarung oder eine Dienstleistung anzufragen: [Bastian-Noel auf GitHub](https://github.com/Bastian-Noel).
