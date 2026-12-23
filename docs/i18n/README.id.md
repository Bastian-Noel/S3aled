<p align="center"><a href="../../README.md">English</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="README.pt.md">Português</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.ru.md">Русский</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.bn.md">বাংলা</a> · <b>Bahasa Indonesia</b> · <a href="README.zh-Hans.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h1 align="center"><img src="../assets/id/banner.svg" alt="S3aled: kirim dan terima file besar, dari server Anda sendiri" width="100%"></h1>

<p align="center">
  <img alt="Gratis untuk pemakaian pribadi, sekolah, perkumpulan, dan internal" src="https://img.shields.io/badge/Pribadi%2C%20sekolah%2C%20tim-gratis-647c60?style=for-the-badge">
  <img alt="Dienkripsi di browser" src="https://img.shields.io/badge/Enkripsi-di%20browser-566f9a?style=for-the-badge">
  <img alt="Dipasang dengan Docker" src="https://img.shields.io/badge/Docker-satu%20perintah-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3, R2, MinIO, atau disk server" src="https://img.shields.io/badge/penyimpanan-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20disk-626b66?style=flat-square">
  <img alt="SQLite atau PostgreSQL" src="https://img.shields.io/badge/database-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="Lisensi PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/lisensi-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>Alternatif WeTransfer yang Anda host sendiri.</b><br>Letakkan file Anda, dapatkan tautan. File tetap berada di server Anda atau di penyimpanan S3 milik Anda, dan orang di ujung sana tidak memerlukan akun.</p>

<p align="center">
  <a href="#instalasi"><b>Instalasi</b></a> ·
  <a href="../en/using.md">Kirim dan terima</a> ·
  <a href="../en/README.md">Dokumentasi</a> ·
  <a href="../en/settings.md">Pengaturan</a> ·
  <a href="../en/security.md">Keamanan</a> ·
  <a href="#lisensi">Lisensi</a>
</p>

## Kegunaannya

| | |
| --- | --- |
| 📦 **File besar**<br>Seluruh folder, secara bawaan hingga 500 GiB per file. | 🔁 **Berlanjut setelah terputus**<br>Saat jaringan putus, pengiriman menunggu, lalu lanjut. |
| 🔒 **Enkripsi di browser**<br>Jika Anda memilihnya, server tidak pernah melihat kuncinya. | 📥 **Permintaan file**<br>Minta file: orang lain meletakkannya di ruang Anda. |
| 🗄️ **Penyimpanan Anda**<br>Disk server, Cloudflare R2, Amazon S3, MinIO, atau beberapa sekaligus. | 👥 **Akun dan batas**<br>Profil, domain e-mail, login perusahaan, autentikasi dua faktor. |
| ⏳ **Tautan terkendali**<br>Tanggal berakhir, jumlah unduhan, kata sandi, kode QR. | 🌍 **14 bahasa**<br>Setiap pengunjung mendapat bahasa browsernya. |

<p align="center"><img src="../assets/id/flow.svg" alt="File langsung berpindah dari browser Anda ke penyimpanan Anda, lalu ke penerima. S3aled hanya menandatangani izinnya." width="100%"></p>

## Hampir 150 pengaturan, tanpa pemrograman

<a href="../en/settings.md"><img src="../assets/id/settings-hero.svg" alt="Hampir 150 pengaturan, tanpa pemrograman: Profil, Otomatisasi, Penyimpanan, Distribusi, Masuk perusahaan, Email" width="100%"></a>

Aturan untuk setiap tim, otomatisasi, file di penyimpanan yang tepat, masuk dengan akun perusahaan. Daftar lengkapnya terbuka: bandingkan.

<p align="center"><a href="../en/settings.md"><b>Lihat pengaturan</b></a> · <a href="../en/all-settings.md"><b>Daftar lengkap</b></a></p>

## Instalasi

<img src="../assets/id/install.svg" alt="Di komputer, server sewaan, NAS, atau tanpa Docker" width="100%">

Pasang [Docker](https://www.docker.com/products/docker-desktop) dan buka sekali. Lalu jalankan perintah untuk sistem Anda:

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

Jawab **1** untuk mencobanya di komputer ini. Di akhir, sebuah tautan muncul: buka tautan itu untuk membuat akun pertama. Selesai.

| Situasi Anda | Panduan |
| --- | --- |
| Mencobanya di komputer saya | [Satu perintah](../en/install.md#on-your-computer) |
| Membukanya untuk orang lain, dengan domain saya | [Server](../en/install.md#on-a-server-with-your-domain) · [Di rumah, tanpa membuka port](../en/install.md#at-home-through-cloudflare-tunnel) |
| Saya punya NAS | [Synology, QNAP, dan lainnya](../en/install.md#on-a-nas) |
| Saya sudah punya proxy | [Caddy, nginx, Traefik](../en/install.md#behind-your-own-proxy) |
| Saya tidak ingin memakai Docker | [Windows](../en/install.md#windows-without-docker) · [Linux](../en/install.md#linux-without-docker) |

## Lihat lebih dekat

<details open>
<summary><b>🔒 Yang tidak pernah dilihat server</b></summary>
<br>
<img src="../assets/id/encryption.svg" alt="Kunci dibuat di browser Anda dan ikut di dalam tautan, setelah tanda #" width="100%">

Enkripsi adalah pilihan, ditentukan untuk setiap transfer. Tanpa enkripsi, pengelola server dapat membaca file. [Apa yang dilindunginya, dan apa yang tidak](../en/security.md).
</details>

<details>
<summary><b>🔁 Koneksi terputus bukan berarti gagal</b></summary>
<br>
<img src="../assets/id/resume.svg" alt="Pengiriman menunggu saat koneksi terputus, lalu berlanjut dari tempat terakhir" width="100%">
</details>

<details>
<summary><b>📥 Dua cara menerima</b></summary>
<br>
<img src="../assets/id/receive.svg" alt="Permintaan file mendatangkan file kepada Anda. Tautan tamu memungkinkan orang tanpa akun mengirim file." width="100%">
</details>

<details>
<summary><b>🗄️ Beberapa penyimpanan</b></summary>
<br>
<img src="../assets/id/storage.svg" alt="Saat satu penyimpanan penuh, yang berikutnya mengambil alih" width="100%">
</details>

<details>
<summary><b>👥 Batas untuk setiap orang</b></summary>
<br>
<img src="../assets/id/limits.svg" alt="Layanan, profil, akun, transfer: batas yang paling ketat berlaku" width="100%">
</details>

<details>
<summary><b>💾 Cadangan yang hanya bisa Anda buka</b></summary>
<br>
<img src="../assets/id/backup.svg" alt="Database dienkripsi setiap hari dan disalin ke penyimpanan yang Anda centang" width="100%">
</details>

## Sejauh mana proyek ini

<img src="../assets/id/status.svg" alt="Yang sudah berfungsi, dan yang akan datang" width="100%">

> [!NOTE]
> S3aled masih muda dan dibuat oleh satu orang. Simpan salinan file penting di tempat lain, seperti pada layanan apa pun.

## Dokumentasi

Dokumentasi tersedia dalam bahasa Inggris dan Prancis.

| Kenali | Jalankan | Ikut serta |
| --- | --- | --- |
| [Kirim dan terima](../en/using.md) | [Instalasi](../en/install.md) | [Berkontribusi](../../CONTRIBUTING.md) |
| [Cara kerja](../en/how-it-works.md) | [Penyimpanan](../en/storage.md) · [E-mail](../en/email.md) | [Mengembangkan](../en/develop.md) |
| [Keamanan](../en/security.md) | [Akun](../en/accounts.md) · [Administrasi](../en/admin.md) | [Laporkan celah](../../SECURITY.md) |
| [Pertanyaan](../en/faq.md) | [Perbarui dan cadangkan](../en/maintain.md) | [Catatan perubahan](../../CHANGELOG.md) |

## Lisensi

Kodenya terbuka untuk dilihat (*source-available*), di bawah [PolyForm Noncommercial 1.0.0](../../LICENSE.md) dengan [izin tambahan](../../LICENSE-EXCEPTIONS.md). Kedua file berbahasa Inggris ini yang menjadi acuan; gambar di bawah merangkumnya.

<img src="../assets/id/licence.svg" alt="Gratis untuk pemakaian pribadi, perkumpulan, sekolah, layanan publik, serta perusahaan untuk timnya dan pertukaran dengan klien. Menjual S3aled atau layanan berbasis S3aled memerlukan perjanjian tertulis." width="100%">

Untuk meminta perjanjian atau jasa: [Bastian-Noel di GitHub](https://github.com/Bastian-Noel).
