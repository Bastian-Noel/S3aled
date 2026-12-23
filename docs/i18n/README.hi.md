<p align="center"><a href="../../README.md">English</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="README.pt.md">Português</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.ru.md">Русский</a> · <a href="README.el.md">Ελληνικά</a> · <b>हिन्दी</b> · <a href="README.bn.md">বাংলা</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.zh-Hans.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h1 align="center"><img src="../assets/hi/banner.svg" alt="S3aled: अपने सर्वर से बड़ी फ़ाइलें भेजें और पाएँ" width="100%"></h1>

<p align="center">
  <img alt="निजी, स्कूल, संस्था और टीम के अंदर इस्तेमाल के लिए मुफ़्त" src="https://img.shields.io/badge/%E0%A4%A8%E0%A4%BF%E0%A4%9C%E0%A5%80%2C%20%E0%A4%B8%E0%A5%8D%E0%A4%95%E0%A5%82%E0%A4%B2%2C%20%E0%A4%9F%E0%A5%80%E0%A4%AE-%E0%A4%AE%E0%A5%81%E0%A4%AB%E0%A4%BC%E0%A5%8D%E0%A4%A4-647c60?style=for-the-badge">
  <img alt="ब्राउज़र में एन्क्रिप्शन" src="https://img.shields.io/badge/%E0%A4%8F%E0%A4%A8%E0%A5%8D%E0%A4%95%E0%A5%8D%E0%A4%B0%E0%A4%BF%E0%A4%AA%E0%A5%8D%E0%A4%B6%E0%A4%A8-%E0%A4%AC%E0%A5%8D%E0%A4%B0%E0%A4%BE%E0%A4%89%E0%A4%9C%E0%A4%BC%E0%A4%B0%20%E0%A4%AE%E0%A5%87%E0%A4%82-566f9a?style=for-the-badge">
  <img alt="Docker से इंस्टॉल होता है" src="https://img.shields.io/badge/Docker-%E0%A4%8F%E0%A4%95%20%E0%A4%95%E0%A4%AE%E0%A4%BE%E0%A4%82%E0%A4%A1-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3, R2, MinIO या सर्वर की डिस्क" src="https://img.shields.io/badge/%E0%A4%B8%E0%A5%8D%E0%A4%9F%E0%A5%8B%E0%A4%B0%E0%A5%87%E0%A4%9C-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20%E0%A4%A1%E0%A4%BF%E0%A4%B8%E0%A5%8D%E0%A4%95-626b66?style=flat-square">
  <img alt="SQLite या PostgreSQL" src="https://img.shields.io/badge/%E0%A4%A1%E0%A5%87%E0%A4%9F%E0%A4%BE%E0%A4%AC%E0%A5%87%E0%A4%B8-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="लाइसेंस PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/%E0%A4%B2%E0%A4%BE%E0%A4%87%E0%A4%B8%E0%A5%87%E0%A4%82%E0%A4%B8-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>WeTransfer का विकल्प, जिसे आप खुद होस्ट करते हैं।</b><br>अपनी फ़ाइलें डालें, लिंक पाएँ। फ़ाइलें आपके सर्वर या आपके अपने S3 स्टोरेज में रहती हैं, और दूसरी तरफ़ वाले व्यक्ति को कोई अकाउंट नहीं चाहिए।</p>

<p align="center">
  <a href="#install"><b>इंस्टॉल करें</b></a> ·
  <a href="../en/using.md">भेजें और पाएँ</a> ·
  <a href="../en/README.md">दस्तावेज़</a> ·
  <a href="../en/settings.md">सेटिंग्स</a> ·
  <a href="../en/security.md">सुरक्षा</a> ·
  <a href="#licence">लाइसेंस</a>
</p>

## यह क्या करता है

| | |
| --- | --- |
| 📦 **बड़ी फ़ाइलें**<br>पूरे फ़ोल्डर, डिफ़ॉल्ट रूप से हर फ़ाइल 500 GiB तक। | 🔁 **रुकावट के बाद फिर शुरू**<br>नेटवर्क कटे तो भेजना रुकता है, फिर आगे बढ़ता है। |
| 🔒 **ब्राउज़र में एन्क्रिप्शन**<br>अगर आप इसे चुनें, तो सर्वर कुंजी कभी नहीं देखता। | 📥 **फ़ाइल अनुरोध**<br>फ़ाइलें माँगें: लोग उन्हें आपकी जगह में डालते हैं। |
| 🗄️ **आपका स्टोरेज**<br>सर्वर की डिस्क, Cloudflare R2, Amazon S3, MinIO, या एक साथ कई। | 👥 **अकाउंट और सीमाएँ**<br>प्रोफ़ाइल, ईमेल डोमेन, कंपनी साइन इन, दो-चरणीय साइन इन। |
| ⏳ **लिंक पर पूरा नियंत्रण**<br>समाप्ति तारीख, डाउनलोड की संख्या, पासवर्ड, QR कोड। | 🌍 **14 भाषाएँ**<br>हर विज़िटर को उसके ब्राउज़र की भाषा मिलती है। |

<p align="center"><img src="../assets/hi/flow.svg" alt="फ़ाइलें आपके ब्राउज़र से सीधे आपके स्टोरेज में, फिर पाने वाले तक जाती हैं। S3aled सिर्फ़ अनुमतियों पर हस्ताक्षर करता है।" width="100%"></p>

## लगभग 150 सेटिंग्स, कोई कोडिंग नहीं

<a href="../en/settings.md"><img src="../assets/hi/settings-hero.svg" alt="लगभग 150 सेटिंग्स, कोई कोडिंग नहीं: प्रोफ़ाइलें, ऑटोमेशन, स्टोरेज, वितरण, कंपनी साइन इन, ईमेल" width="100%"></a>

हर टीम के लिए नियम, ऑटोमेशन, सही स्टोरेज में फ़ाइलें, कंपनी के अकाउंट से साइन इन। पूरी सूची सार्वजनिक है: तुलना करें।

<p align="center"><a href="../en/settings.md"><b>सेटिंग्स देखें</b></a> · <a href="../en/all-settings.md"><b>पूरी सूची</b></a></p>

<a id="install"></a>

## इंस्टॉल करें

<img src="../assets/hi/install.svg" alt="कंप्यूटर पर, किराए के सर्वर पर, NAS पर, या Docker के बिना" width="100%">

[Docker](https://www.docker.com/products/docker-desktop) इंस्टॉल करें और उसे एक बार खोलें। फिर अपने सिस्टम का कमांड चलाएँ:

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

इसी कंप्यूटर पर आज़माने के लिए **1** उत्तर दें। अंत में एक लिंक दिखता है: पहला अकाउंट बनाने के लिए उसे खोलें। बस इतना ही।

| आपकी स्थिति | गाइड |
| --- | --- |
| अपने कंप्यूटर पर आज़माना | [एक कमांड](../en/install.md#on-your-computer) |
| अपने डोमेन के साथ दूसरों के लिए खोलना | [सर्वर](../en/install.md#on-a-server-with-your-domain) · [घर पर, कोई पोर्ट खोले बिना](../en/install.md#at-home-through-cloudflare-tunnel) |
| मेरे पास NAS है | [Synology, QNAP और अन्य](../en/install.md#on-a-nas) |
| मेरे पास पहले से प्रॉक्सी है | [Caddy, nginx, Traefik](../en/install.md#behind-your-own-proxy) |
| मुझे Docker नहीं चाहिए | [Windows](../en/install.md#windows-without-docker) · [Linux](../en/install.md#linux-without-docker) |

## करीब से देखें

<details open>
<summary><b>🔒 सर्वर क्या कभी नहीं देखता</b></summary>
<br>
<img src="../assets/hi/encryption.svg" alt="कुंजी आपके ब्राउज़र में बनती है और लिंक में # के बाद जाती है" width="100%">

एन्क्रिप्शन आपकी पसंद है, जिसे हर ट्रांसफ़र के लिए चुना जाता है। इसके बिना, सर्वर चलाने वाला व्यक्ति फ़ाइलें पढ़ सकता है। [यह किससे बचाता है, और किससे नहीं](../en/security.md)।
</details>

<details>
<summary><b>🔁 रुकावट का मतलब नाकामी नहीं</b></summary>
<br>
<img src="../assets/hi/resume.svg" alt="कनेक्शन टूटने पर भेजना रुकता है, फिर वहीं से आगे बढ़ता है" width="100%">
</details>

<details>
<summary><b>📥 फ़ाइलें पाने के दो तरीके</b></summary>
<br>
<img src="../assets/hi/receive.svg" alt="फ़ाइल अनुरोध से फ़ाइलें आप तक आती हैं। गेस्ट लिंक से बिना अकाउंट वाला व्यक्ति फ़ाइलें भेज सकता है।" width="100%">
</details>

<details>
<summary><b>🗄️ कई स्टोरेज</b></summary>
<br>
<img src="../assets/hi/storage.svg" alt="जब एक स्टोरेज भर जाता है, तो अगला उसकी जगह लेता है" width="100%">
</details>

<details>
<summary><b>👥 हर व्यक्ति के लिए सीमाएँ</b></summary>
<br>
<img src="../assets/hi/limits.svg" alt="सेवा, प्रोफ़ाइल, अकाउंट, ट्रांसफ़र: सबसे सख्त सीमा लागू होती है" width="100%">
</details>

<details>
<summary><b>💾 बैकअप जिन्हें सिर्फ़ आप खोल सकते हैं</b></summary>
<br>
<img src="../assets/hi/backup.svg" alt="डेटाबेस हर दिन एन्क्रिप्ट होकर आपके चुने हुए स्टोरेज में कॉपी होता है" width="100%">
</details>

## प्रोजेक्ट अभी कहाँ है

<img src="../assets/hi/status.svg" alt="क्या काम करता है, और आगे क्या आएगा" width="100%">

> [!NOTE]
> S3aled नया है और इसे एक ही व्यक्ति बनाता है। किसी भी सेवा की तरह, ज़रूरी फ़ाइलों की एक कॉपी कहीं और भी रखें।

## दस्तावेज़

दस्तावेज़ अंग्रेज़ी और फ़्रेंच में हैं।

| जानें | चलाएँ | हिस्सा लें |
| --- | --- | --- |
| [भेजें और पाएँ](../en/using.md) | [इंस्टॉल करें](../en/install.md) | [योगदान दें](../../CONTRIBUTING.md) |
| [यह कैसे काम करता है](../en/how-it-works.md) | [स्टोरेज](../en/storage.md) · [ईमेल](../en/email.md) | [डेवलप करें](../en/develop.md) |
| [सुरक्षा](../en/security.md) | [अकाउंट](../en/accounts.md) · [एडमिन](../en/admin.md) | [खामी की रिपोर्ट करें](../../SECURITY.md) |
| [सवाल](../en/faq.md) | [अपडेट और बैकअप](../en/maintain.md) | [बदलावों की सूची](../../CHANGELOG.md) |

<a id="licence"></a>

## लाइसेंस

कोड सार्वजनिक है (*सोर्स कोड उपलब्ध*), [PolyForm Noncommercial 1.0.0](../../LICENSE.md) और [अतिरिक्त अनुमतियों](../../LICENSE-EXCEPTIONS.md) के तहत। नियम इन दो फ़ाइलों में हैं; तस्वीर उनका सार बताती है।

<img src="../assets/hi/licence.svg" alt="निजी इस्तेमाल, संस्थाओं, स्कूलों, सरकारी सेवाओं, और अपनी टीम तथा ग्राहकों से लेन-देन करने वाली कंपनियों के लिए मुफ़्त। S3aled या उस पर आधारित सेवा बेचने के लिए लिखित समझौता चाहिए।" width="100%">

समझौता या सेवा माँगने के लिए: [GitHub पर Bastian-Noel](https://github.com/Bastian-Noel)।
