<p align="center"><a href="../../README.md">English</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="README.pt.md">Português</a> · <a href="README.de.md">Deutsch</a> · <b>Italiano</b> · <a href="README.nl.md">Nederlands</a> · <a href="README.ru.md">Русский</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.zh-Hans.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h1 align="center"><img src="../assets/it/banner.svg" alt="S3aled: inviare e ricevere file grandi, dal proprio server" width="100%"></h1>

<p align="center">
  <img alt="Gratis per uso personale, una scuola, un'associazione o un team" src="https://img.shields.io/badge/Privati%2C%20scuole%2C%20team-gratis-647c60?style=for-the-badge">
  <img alt="Cifrato nel browser" src="https://img.shields.io/badge/Cifratura-nel%20browser-566f9a?style=for-the-badge">
  <img alt="Si installa con Docker" src="https://img.shields.io/badge/Docker-un%20comando-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3, R2, MinIO o disco del server" src="https://img.shields.io/badge/archiviazione-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20disco-626b66?style=flat-square">
  <img alt="SQLite o PostgreSQL" src="https://img.shields.io/badge/database-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="Licenza PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/licenza-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>Un'alternativa a WeTransfer da ospitare in proprio.</b><br>Si caricano i file e si ottiene un link. Restano sul proprio server o nella propria archiviazione S3, e chi è dall'altra parte non ha bisogno di un account.</p>

<p align="center">
  <a href="#installare"><b>Installare</b></a> ·
  <a href="../en/using.md">Inviare e ricevere</a> ·
  <a href="../en/README.md">Documentazione</a> ·
  <a href="../en/settings.md">Impostazioni</a> ·
  <a href="../en/security.md">Sicurezza</a> ·
  <a href="#licenza">Licenza</a>
</p>

## Cosa fa

| | |
| --- | --- |
| 📦 **File grandi**<br>Cartelle intere, fino a 500 GiB per file per impostazione predefinita. | 🔁 **Riprende dopo un'interruzione**<br>La rete cade, l'invio aspetta, poi continua. |
| 🔒 **Cifratura nel browser**<br>Se attivata, il server non vede mai la chiave. | 📥 **Richieste di file**<br>Si chiedono dei file e arrivano nel proprio spazio. |
| 🗄️ **Archiviazione a scelta**<br>Disco del server, Cloudflare R2, Amazon S3, MinIO, o più di una insieme. | 👥 **Account e limiti**<br>Profili, domini e-mail, accesso aziendale, autenticazione a due fattori. |
| ⏳ **Link sotto controllo**<br>Data di scadenza, numero di download, password, codice QR. | 🌍 **14 lingue**<br>Ogni visitatore vede quella del suo browser. |

<p align="center"><img src="../assets/it/flow.svg" alt="I file vanno direttamente dal browser all'archiviazione, poi al destinatario. S3aled firma solo le autorizzazioni." width="100%"></p>

## Quasi 150 impostazioni, niente da programmare

<a href="../en/settings.md"><img src="../assets/it/settings-hero.svg" alt="Quasi 150 impostazioni, niente da programmare: Profili, Automazioni, Archiviazioni, Distribuzione, Accesso aziendale, E-mail" width="100%"></a>

Regole per ogni gruppo, automazioni, file salvati nel posto giusto, accesso con l'account aziendale. L'elenco completo è pubblico: confrontate.

<p align="center"><a href="../en/settings.md"><b>Vedere le impostazioni</b></a> · <a href="../en/all-settings.md"><b>L'elenco completo</b></a></p>

## Installare

<img src="../assets/it/install.svg" alt="Su un computer, un server a noleggio, un NAS o senza Docker" width="100%">

Installare [Docker](https://www.docker.com/products/docker-desktop) e aprirlo una volta. Poi eseguire il comando per il proprio sistema:

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

Rispondere **1** per provarlo su questo computer. Alla fine compare un link: aprirlo per creare il primo account. È tutto.

| Situazione | Guida |
| --- | --- |
| Provarlo sul mio computer | [Un comando](../en/install.md#on-your-computer) |
| Aprirlo ad altri, con il mio dominio | [Server](../en/install.md#on-a-server-with-your-domain) · [A casa, senza aprire porte](../en/install.md#at-home-through-cloudflare-tunnel) |
| Ho un NAS | [Synology, QNAP e altri](../en/install.md#on-a-nas) |
| Ho già un proxy | [Caddy, nginx, Traefik](../en/install.md#behind-your-own-proxy) |
| Non voglio Docker | [Windows](../en/install.md#windows-without-docker) · [Linux](../en/install.md#linux-without-docker) |

## Più da vicino

<details open>
<summary><b>🔒 Ciò che il server non vede mai</b></summary>
<br>
<img src="../assets/it/encryption.svg" alt="La chiave viene creata nel browser e viaggia nel link, dopo il #" width="100%">

La cifratura è una scelta, fatta per ogni invio. Senza, chi gestisce il server può leggere i file. [Da cosa protegge e da cosa no](../en/security.md).
</details>

<details>
<summary><b>🔁 Un'interruzione non è un errore</b></summary>
<br>
<img src="../assets/it/resume.svg" alt="L'invio aspetta quando si perde la connessione, poi riparte da dove si era fermato" width="100%">
</details>

<details>
<summary><b>📥 Due modi per ricevere</b></summary>
<br>
<img src="../assets/it/receive.svg" alt="Con una richiesta arrivano dei file. Un link ospite permette a una persona senza account di inviarne." width="100%">
</details>

<details>
<summary><b>🗄️ Più archiviazioni</b></summary>
<br>
<img src="../assets/it/storage.svg" alt="Quando un'archiviazione è piena, subentra la successiva" width="100%">
</details>

<details>
<summary><b>👥 Limiti per ciascuno</b></summary>
<br>
<img src="../assets/it/limits.svg" alt="Il servizio, il profilo, l'account, l'invio: vince il limite più stretto" width="100%">
</details>

<details>
<summary><b>💾 Backup apribili solo da Lei</b></summary>
<br>
<img src="../assets/it/backup.svg" alt="Il database viene cifrato ogni giorno e copiato nelle archiviazioni selezionate" width="100%">
</details>

## A che punto è il progetto

<img src="../assets/it/status.svg" alt="Cosa funziona e cosa arriverà" width="100%">

> [!NOTE]
> S3aled è giovane ed è fatto da una sola persona. Meglio conservare altrove una copia dei file importanti, come con qualsiasi servizio.

## Documentazione

La documentazione è in inglese e in francese.

| Scoprire | Mettere in funzione | Partecipare |
| --- | --- | --- |
| [Inviare e ricevere](../en/using.md) | [Installare](../en/install.md) | [Contribuire](../../CONTRIBUTING.md) |
| [Funzionamento](../en/how-it-works.md) | [Archiviazione](../en/storage.md) · [E-mail](../en/email.md) | [Sviluppare](../en/develop.md) |
| [Sicurezza](../en/security.md) | [Account](../en/accounts.md) · [Amministrazione](../en/admin.md) | [Segnalare una vulnerabilità](../../SECURITY.md) |
| [Domande](../en/faq.md) | [Aggiornare e fare backup](../en/maintain.md) | [Modifiche](../../CHANGELOG.md) |

## Licenza

Il codice è pubblico (*codice sorgente disponibile*), con licenza [PolyForm Noncommercial 1.0.0](../../LICENSE.md) e [permessi aggiuntivi](../../LICENSE-EXCEPTIONS.md). Questi due file, in inglese, fanno fede; l'immagine li riassume.

<img src="../assets/it/licence.svg" alt="Gratis per uso personale, un'associazione, una scuola, un servizio pubblico e un'azienda per i suoi team e i suoi clienti. Vendere S3aled o un servizio basato su di esso richiede un accordo scritto." width="100%">

Per chiedere un accordo o un servizio: [Bastian-Noel su GitHub](https://github.com/Bastian-Noel).
