<p align="center"><a href="../../README.md">English</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="README.pt.md">Português</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.ru.md">Русский</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.hi.md">हिन्दी</a> · <b>বাংলা</b> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.zh-Hans.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h1 align="center"><img src="../assets/bn/banner.svg" alt="S3aled: নিজের সার্ভার থেকে বড় ফাইল পাঠান ও গ্রহণ করুন" width="100%"></h1>

<p align="center">
  <img alt="ব্যক্তিগত, স্কুল, সংগঠন ও দলের ভেতরের ব্যবহারে বিনামূল্যে" src="https://img.shields.io/badge/%E0%A6%AC%E0%A7%8D%E0%A6%AF%E0%A6%95%E0%A7%8D%E0%A6%A4%E0%A6%BF%E0%A6%97%E0%A6%A4%2C%20%E0%A6%B8%E0%A7%8D%E0%A6%95%E0%A7%81%E0%A6%B2%2C%20%E0%A6%A6%E0%A6%B2-%E0%A6%AC%E0%A6%BF%E0%A6%A8%E0%A6%BE%E0%A6%AE%E0%A7%82%E0%A6%B2%E0%A7%8D%E0%A6%AF%E0%A7%87-647c60?style=for-the-badge">
  <img alt="ব্রাউজারেই এনক্রিপশন" src="https://img.shields.io/badge/%E0%A6%8F%E0%A6%A8%E0%A6%95%E0%A7%8D%E0%A6%B0%E0%A6%BF%E0%A6%AA%E0%A6%B6%E0%A6%A8-%E0%A6%AC%E0%A7%8D%E0%A6%B0%E0%A6%BE%E0%A6%89%E0%A6%9C%E0%A6%BE%E0%A6%B0%E0%A7%87-566f9a?style=for-the-badge">
  <img alt="Docker দিয়ে ইনস্টল হয়" src="https://img.shields.io/badge/Docker-%E0%A6%8F%E0%A6%95%E0%A6%9F%E0%A6%BF%20%E0%A6%95%E0%A6%AE%E0%A6%BE%E0%A6%A8%E0%A7%8D%E0%A6%A1-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3, R2, MinIO বা সার্ভারের ডিস্ক" src="https://img.shields.io/badge/%E0%A6%B8%E0%A7%8D%E0%A6%9F%E0%A7%8B%E0%A6%B0%E0%A7%87%E0%A6%9C-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20%E0%A6%A1%E0%A6%BF%E0%A6%B8%E0%A7%8D%E0%A6%95-626b66?style=flat-square">
  <img alt="SQLite বা PostgreSQL" src="https://img.shields.io/badge/%E0%A6%A1%E0%A7%87%E0%A6%9F%E0%A6%BE%E0%A6%AC%E0%A7%87%E0%A6%B8-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="লাইসেন্স PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/%E0%A6%B2%E0%A6%BE%E0%A6%87%E0%A6%B8%E0%A7%87%E0%A6%A8%E0%A7%8D%E0%A6%B8-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>WeTransfer-এর বিকল্প, যা আপনি নিজেই হোস্ট করেন।</b><br>ফাইল দিন, লিংক নিন। ফাইলগুলো আপনার সার্ভারে বা আপনার নিজের S3 স্টোরেজে থাকে, আর অন্য প্রান্তের মানুষটির কোনো অ্যাকাউন্ট লাগে না।</p>

<p align="center">
  <a href="#install"><b>ইনস্টল</b></a> ·
  <a href="../en/using.md">পাঠানো ও গ্রহণ</a> ·
  <a href="../en/README.md">ডকুমেন্টেশন</a> ·
  <a href="../en/settings.md">সেটিংস</a> ·
  <a href="../en/security.md">নিরাপত্তা</a> ·
  <a href="#licence">লাইসেন্স</a>
</p>

## এটি কী করে

| | |
| --- | --- |
| 📦 **বড় ফাইল**<br>পুরো ফোল্ডার, ডিফল্টভাবে প্রতি ফাইলে 500 GiB পর্যন্ত। | 🔁 **বিচ্ছিন্ন হলেও আবার চলে**<br>নেটওয়ার্ক গেলে পাঠানো থেমে থাকে, পরে আবার চলে। |
| 🔒 **ব্রাউজারেই এনক্রিপশন**<br>এটি বেছে নিলে সার্ভার কখনো কী দেখে না। | 📥 **ফাইল অনুরোধ**<br>ফাইল চান: মানুষ সেগুলো আপনার জায়গায় জমা দেয়। |
| 🗄️ **আপনার স্টোরেজ**<br>সার্ভারের ডিস্ক, Cloudflare R2, Amazon S3, MinIO, বা একসঙ্গে কয়েকটি। | 👥 **অ্যাকাউন্ট ও সীমা**<br>প্রোফাইল, ইমেল ডোমেইন, কোম্পানির সাইন ইন, দুই ধাপে সাইন ইন। |
| ⏳ **লিংক আপনার নিয়ন্ত্রণে**<br>শেষ তারিখ, ডাউনলোডের সংখ্যা, পাসওয়ার্ড, QR কোড। | 🌍 **14টি ভাষা**<br>প্রত্যেক দর্শক তাঁর ব্রাউজারের ভাষা পান। |

<p align="center"><img src="../assets/bn/flow.svg" alt="ফাইল সরাসরি আপনার ব্রাউজার থেকে আপনার স্টোরেজে, তারপর প্রাপকের কাছে যায়। S3aled শুধু অনুমতিগুলোতে স্বাক্ষর করে।" width="100%"></p>

## প্রায় 150টি সেটিংস, কোনো কোডিং নেই

<a href="../en/settings.md"><img src="../assets/bn/settings-hero.svg" alt="প্রায় 150টি সেটিংস, কোনো কোডিং নেই: প্রোফাইল, অটোমেশন, স্টোরেজ, বণ্টন, কোম্পানির সাইন ইন, ইমেল" width="100%"></a>

প্রতিটি দলের জন্য নিয়ম, অটোমেশন, সঠিক স্টোরেজে ফাইল, কোম্পানির অ্যাকাউন্ট দিয়ে সাইন ইন। পুরো তালিকা সবার জন্য খোলা: তুলনা করুন।

<p align="center"><a href="../en/settings.md"><b>সেটিংস দেখুন</b></a> · <a href="../en/all-settings.md"><b>পুরো তালিকা</b></a></p>

<a id="install"></a>

## ইনস্টল

<img src="../assets/bn/install.svg" alt="কম্পিউটারে, ভাড়া করা সার্ভারে, NAS-এ, বা Docker ছাড়া" width="100%">

[Docker](https://www.docker.com/products/docker-desktop) ইনস্টল করে একবার খুলুন। তারপর আপনার সিস্টেমের কমান্ডটি চালান:

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

এই কম্পিউটারে চেষ্টা করতে **1** উত্তর দিন। শেষে একটি লিংক দেখা যায়: প্রথম অ্যাকাউন্ট তৈরি করতে সেটি খুলুন। ব্যস।

| আপনার পরিস্থিতি | গাইড |
| --- | --- |
| নিজের কম্পিউটারে পরখ করা | [একটি কমান্ড](../en/install.md#on-your-computer) |
| নিজের ডোমেইনে অন্যদের জন্য খোলা | [সার্ভার](../en/install.md#on-a-server-with-your-domain) · [বাড়িতে, কোনো পোর্ট না খুলে](../en/install.md#at-home-through-cloudflare-tunnel) |
| আমার একটি NAS আছে | [Synology, QNAP ও অন্যান্য](../en/install.md#on-a-nas) |
| আমার আগে থেকেই প্রক্সি আছে | [Caddy, nginx, Traefik](../en/install.md#behind-your-own-proxy) |
| আমি Docker চাই না | [Windows](../en/install.md#windows-without-docker) · [Linux](../en/install.md#linux-without-docker) |

## কাছ থেকে দেখা

<details open>
<summary><b>🔒 সার্ভার যা কখনো দেখে না</b></summary>
<br>
<img src="../assets/bn/encryption.svg" alt="কী তৈরি হয় আপনার ব্রাউজারে এবং লিংকের # চিহ্নের পরে থেকে যায়" width="100%">

এনক্রিপশন ঐচ্ছিক, প্রতিটি ট্রান্সফারের জন্য আলাদা করে বেছে নেওয়া হয়। এটি না থাকলে, যিনি সার্ভার চালান তিনি ফাইলগুলো পড়তে পারেন। [এটি কী থেকে রক্ষা করে, আর কী থেকে করে না](../en/security.md)।
</details>

<details>
<summary><b>🔁 সংযোগ কাটা মানে ব্যর্থতা নয়</b></summary>
<br>
<img src="../assets/bn/resume.svg" alt="সংযোগ হারালে পাঠানো অপেক্ষা করে, তারপর যেখানে থেমেছিল সেখান থেকে চলে" width="100%">
</details>

<details>
<summary><b>📥 ফাইল পাওয়ার দুটি উপায়</b></summary>
<br>
<img src="../assets/bn/receive.svg" alt="ফাইল অনুরোধে ফাইল আপনার কাছে আসে। অতিথি লিংকে অ্যাকাউন্ট ছাড়াই কেউ ফাইল পাঠাতে পারেন।" width="100%">
</details>

<details>
<summary><b>🗄️ একাধিক স্টোরেজ</b></summary>
<br>
<img src="../assets/bn/storage.svg" alt="একটি স্টোরেজ ভরে গেলে পরেরটি দায়িত্ব নেয়" width="100%">
</details>

<details>
<summary><b>👥 প্রত্যেকের জন্য সীমা</b></summary>
<br>
<img src="../assets/bn/limits.svg" alt="সেবা, প্রোফাইল, অ্যাকাউন্ট, ট্রান্সফার: সবচেয়ে কড়া সীমাটিই খাটে" width="100%">
</details>

<details>
<summary><b>💾 ব্যাকআপ, যা শুধু আপনিই খুলতে পারেন</b></summary>
<br>
<img src="../assets/bn/backup.svg" alt="ডেটাবেস প্রতিদিন এনক্রিপ্ট হয়ে আপনার টিক দেওয়া স্টোরেজগুলোতে কপি হয়" width="100%">
</details>

## প্রকল্প এখন কোথায়

<img src="../assets/bn/status.svg" alt="কী কাজ করে, আর এরপর কী আসছে" width="100%">

> [!NOTE]
> S3aled নতুন, আর এটি একজন মানুষই তৈরি করছেন। যেকোনো সেবার মতোই, জরুরি ফাইলের একটি কপি অন্য কোথাও রাখুন।

## ডকুমেন্টেশন

ডকুমেন্টেশন ইংরেজি ও ফরাসি ভাষায় আছে।

| জানুন | চালান | অংশ নিন |
| --- | --- | --- |
| [পাঠানো ও গ্রহণ](../en/using.md) | [ইনস্টল](../en/install.md) | [অবদান রাখুন](../../CONTRIBUTING.md) |
| [কীভাবে কাজ করে](../en/how-it-works.md) | [স্টোরেজ](../en/storage.md) · [ইমেল](../en/email.md) | [ডেভেলপ করুন](../en/develop.md) |
| [নিরাপত্তা](../en/security.md) | [অ্যাকাউন্ট](../en/accounts.md) · [অ্যাডমিন](../en/admin.md) | [ত্রুটি জানান](../../SECURITY.md) |
| [প্রশ্ন](../en/faq.md) | [আপডেট ও ব্যাকআপ](../en/maintain.md) | [পরিবর্তনের তালিকা](../../CHANGELOG.md) |

<a id="licence"></a>

## লাইসেন্স

কোডটি প্রকাশ্য (*সোর্স কোড উপলভ্য*), [PolyForm Noncommercial 1.0.0](../../LICENSE.md) এবং [অতিরিক্ত অনুমতি](../../LICENSE-EXCEPTIONS.md)-সহ। এই দুটি ফাইলই নিয়ম; ছবিটি তার সারাংশ।

<img src="../assets/bn/licence.svg" alt="ব্যক্তিগত ব্যবহার, সংগঠন, স্কুল, সরকারি সেবা, এবং নিজের দল ও ক্লায়েন্টদের সঙ্গে আদান-প্রদানে কোম্পানির জন্য বিনামূল্যে। S3aled বা তার ভিত্তিতে তৈরি সেবা বিক্রি করতে লিখিত চুক্তি লাগে।" width="100%">

চুক্তি বা সেবা চাইতে: [GitHub-এ Bastian-Noel](https://github.com/Bastian-Noel)।
