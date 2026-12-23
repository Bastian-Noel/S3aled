<p align="center"><b>English</b> · <a href="docs/i18n/README.fr.md">Français</a> · <a href="docs/i18n/README.es.md">Español</a> · <a href="docs/i18n/README.pt.md">Português</a> · <a href="docs/i18n/README.de.md">Deutsch</a> · <a href="docs/i18n/README.it.md">Italiano</a> · <a href="docs/i18n/README.nl.md">Nederlands</a> · <a href="docs/i18n/README.ru.md">Русский</a> · <a href="docs/i18n/README.el.md">Ελληνικά</a> · <a href="docs/i18n/README.hi.md">हिन्दी</a> · <a href="docs/i18n/README.bn.md">বাংলা</a> · <a href="docs/i18n/README.id.md">Bahasa Indonesia</a> · <a href="docs/i18n/README.zh-Hans.md">简体中文</a> · <a href="docs/i18n/README.ja.md">日本語</a></p>

<h1 align="center"><img src="docs/assets/en/banner.svg" alt="S3aled: send and receive large files, from your own server" width="100%"></h1>

<p align="center">
  <img alt="Free for personal, school, association and in-house use" src="https://img.shields.io/badge/Personal%2C%20schools%2C%20teams-free-647c60?style=for-the-badge">
  <img alt="Encrypted in the browser" src="https://img.shields.io/badge/Encryption-in%20the%20browser-566f9a?style=for-the-badge">
  <img alt="Installs with Docker" src="https://img.shields.io/badge/Docker-one%20command-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3, R2, MinIO or server disk" src="https://img.shields.io/badge/storage-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20disk-626b66?style=flat-square">
  <img alt="SQLite or PostgreSQL" src="https://img.shields.io/badge/database-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="Licence PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/licence-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>A self-hosted alternative to WeTransfer.</b><br>Drop your files, get a link. They stay on your server or in your own S3 storage, and the person at the other end needs no account.</p>

<p align="center">
  <a href="#install"><b>Install</b></a> ·
  <a href="docs/en/using.md">Send and receive</a> ·
  <a href="docs/en/README.md">Documentation</a> ·
  <a href="docs/en/settings.md">Settings</a> ·
  <a href="docs/en/security.md">Security</a> ·
  <a href="#licence">Licence</a>
</p>

## What it does

| | |
| --- | --- |
| 📦 **Large files**<br>Whole folders, up to 500 GiB per file by default. | 🔁 **Resumes after a cut**<br>The network drops, sending waits, then goes on. |
| 🔒 **Encryption in the browser**<br>If you choose it, the server never sees the key. | 📥 **File requests**<br>Ask for files: people drop them in your space. |
| 🗄️ **Your storage**<br>Server disk, Cloudflare R2, Amazon S3, MinIO, or several at once. | 👥 **Accounts and limits**<br>Profiles, e-mail domains, company sign-in, two-step sign-in. |
| ⏳ **Links under control**<br>End date, number of downloads, password, QR code. | 🌍 **14 languages**<br>Each visitor gets the one of their browser. |

<p align="center"><img src="docs/assets/en/flow.svg" alt="Files go straight from your browser to your storage, then to your recipient. S3aled only signs the permissions." width="100%"></p>

## Nearly 150 settings, nothing to code

<a href="docs/en/settings.md"><img src="docs/assets/en/settings-hero.svg" alt="Nearly 150 settings, nothing to code: Profiles, Automations, Storages, Distribution, Company sign-in, E-mails" width="100%"></a>

Rules for each team, automations, files sent to the right storage, sign-in with the company account. The full list is public: compare.

<p align="center"><a href="docs/en/settings.md"><b>See the settings</b></a> · <a href="docs/en/all-settings.md"><b>The full list</b></a></p>

## Install

<img src="docs/assets/en/install.svg" alt="On a computer, a rented server, a NAS, or without Docker" width="100%">

Install [Docker](https://www.docker.com/products/docker-desktop) and open it once. Then run the command for your system:

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

Answer **1** to try it on this computer. At the end, a link appears: open it to create the first account. That's it.

| Your situation | Guide |
| --- | --- |
| Try it on my computer | [One command](docs/en/install.md#on-your-computer) |
| Open it to others, with my domain | [Server](docs/en/install.md#on-a-server-with-your-domain) · [At home, without opening a port](docs/en/install.md#at-home-through-cloudflare-tunnel) |
| I have a NAS | [Synology, QNAP and others](docs/en/install.md#on-a-nas) |
| I already have a proxy | [Caddy, nginx, Traefik](docs/en/install.md#behind-your-own-proxy) |
| I don't want Docker | [Windows](docs/en/install.md#windows-without-docker) · [Linux](docs/en/install.md#linux-without-docker) |

## A closer look

<details open>
<summary><b>🔒 What the server never sees</b></summary>
<br>
<img src="docs/assets/en/encryption.svg" alt="The key is made in your browser and travels in the link, after the #" width="100%">

Encryption is a choice, made for each transfer. Without it, whoever runs the server can read the files. [What it protects from, and what it does not](docs/en/security.md).
</details>

<details>
<summary><b>🔁 A cut is not a failure</b></summary>
<br>
<img src="docs/assets/en/resume.svg" alt="Sending waits when the connection is lost, then resumes where it stopped" width="100%">
</details>

<details>
<summary><b>📥 Two ways to receive</b></summary>
<br>
<img src="docs/assets/en/receive.svg" alt="A file request brings files to you. A guest link lets someone without an account send files." width="100%">
</details>

<details>
<summary><b>🗄️ Several storages</b></summary>
<br>
<img src="docs/assets/en/storage.svg" alt="When one storage is full, the next takes over" width="100%">
</details>

<details>
<summary><b>👥 Limits for each person</b></summary>
<br>
<img src="docs/assets/en/limits.svg" alt="The service, the profile, the account, the transfer: the narrowest limit wins" width="100%">
</details>

<details>
<summary><b>💾 Backups only you can open</b></summary>
<br>
<img src="docs/assets/en/backup.svg" alt="The database is encrypted each day and copied to the storages you tick" width="100%">
</details>

## Where the project stands

<img src="docs/assets/en/status.svg" alt="What works, and what comes next" width="100%">

> [!NOTE]
> S3aled is young and made by one person. Keep a copy of important files elsewhere, as with any service.

## Documentation

| Discover | Run | Take part |
| --- | --- | --- |
| [Send and receive](docs/en/using.md) | [Install](docs/en/install.md) | [Contribute](CONTRIBUTING.md) |
| [How it works](docs/en/how-it-works.md) | [Storage](docs/en/storage.md) · [E-mail](docs/en/email.md) | [Develop](docs/en/develop.md) |
| [Security](docs/en/security.md) | [Accounts](docs/en/accounts.md) · [Administration](docs/en/admin.md) | [Report a flaw](SECURITY.md) |
| [Questions](docs/en/faq.md) | [Update and back up](docs/en/maintain.md) | [Changelog](CHANGELOG.md) |

## Licence

The code is public (*source-available*), under [PolyForm Noncommercial 1.0.0](LICENSE.md) with [additional permissions](LICENSE-EXCEPTIONS.md). These two files are the rule; the picture sums them up.

<img src="docs/assets/en/licence.svg" alt="Free for personal use, associations, schools, public services, and companies for their teams and exchanges with clients. Selling S3aled or a service based on it needs a written agreement." width="100%">

To ask for an agreement or a service: [Bastian-Noel on GitHub](https://github.com/Bastian-Noel).
