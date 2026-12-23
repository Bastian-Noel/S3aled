<p align="center"><a href="../../README.md">English</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="README.pt.md">Português</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <b>Русский</b> · <a href="README.el.md">Ελληνικά</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.zh-Hans.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h1 align="center"><img src="../assets/ru/banner.svg" alt="S3aled: отправляйте и получайте большие файлы со своего сервера" width="100%"></h1>

<p align="center">
  <img alt="Бесплатно для личного использования, школы, объединения и внутри организации" src="https://img.shields.io/badge/%D0%A7%D0%B0%D1%81%D1%82%D0%BD%D1%8B%D0%BC%20%D0%BB%D0%B8%D1%86%D0%B0%D0%BC%2C%20%D1%88%D0%BA%D0%BE%D0%BB%D0%B0%D0%BC%2C%20%D0%BA%D0%BE%D0%BC%D0%B0%D0%BD%D0%B4%D0%B0%D0%BC-%D0%B1%D0%B5%D1%81%D0%BF%D0%BB%D0%B0%D1%82%D0%BD%D0%BE-647c60?style=for-the-badge">
  <img alt="Шифрование в браузере" src="https://img.shields.io/badge/%D0%A8%D0%B8%D1%84%D1%80%D0%BE%D0%B2%D0%B0%D0%BD%D0%B8%D0%B5-%D0%B2%20%D0%B1%D1%80%D0%B0%D1%83%D0%B7%D0%B5%D1%80%D0%B5-566f9a?style=for-the-badge">
  <img alt="Устанавливается с Docker" src="https://img.shields.io/badge/Docker-%D0%BE%D0%B4%D0%BD%D0%B0%20%D0%BA%D0%BE%D0%BC%D0%B0%D0%BD%D0%B4%D0%B0-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3, R2, MinIO или диск сервера" src="https://img.shields.io/badge/%D1%85%D1%80%D0%B0%D0%BD%D0%B8%D0%BB%D0%B8%D1%89%D0%B5-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20%D0%B4%D0%B8%D1%81%D0%BA-626b66?style=flat-square">
  <img alt="SQLite или PostgreSQL" src="https://img.shields.io/badge/%D0%B1%D0%B0%D0%B7%D0%B0%20%D0%B4%D0%B0%D0%BD%D0%BD%D1%8B%D1%85-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="Лицензия PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/%D0%BB%D0%B8%D1%86%D0%B5%D0%BD%D0%B7%D0%B8%D1%8F-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>Замена WeTransfer на вашем собственном сервере.</b><br>Перетащите файлы и получите ссылку. Файлы остаются на вашем сервере или в вашем хранилище S3, а получателю не нужен аккаунт.</p>

<p align="center">
  <a href="#установка"><b>Установка</b></a> ·
  <a href="../en/using.md">Отправка и получение</a> ·
  <a href="../en/README.md">Документация</a> ·
  <a href="../en/settings.md">Настройки</a> ·
  <a href="../en/security.md">Безопасность</a> ·
  <a href="#лицензия">Лицензия</a>
</p>

## Что умеет S3aled

| | |
| --- | --- |
| 📦 **Большие файлы**<br>Целые папки, по умолчанию до 500 ГиБ на файл. | 🔁 **Продолжает после обрыва**<br>Пропала сеть — передача ждёт, потом идёт дальше. |
| 🔒 **Шифрование в браузере**<br>Если вы его включили, сервер никогда не видит ключ. | 📥 **Запросы файлов**<br>Попросите файлы: люди загрузят их в ваше пространство. |
| 🗄️ **Ваше хранилище**<br>Диск сервера, Cloudflare R2, Amazon S3, MinIO или несколько сразу. | 👥 **Аккаунты и лимиты**<br>Профили, почтовые домены, вход через компанию, двухфакторная аутентификация. |
| ⏳ **Ссылки под контролем**<br>Срок действия, число скачиваний, пароль, QR-код. | 🌍 **14 языков**<br>Каждый посетитель видит язык своего браузера. |

<p align="center"><img src="../assets/ru/flow.svg" alt="Файлы идут прямо из вашего браузера в ваше хранилище, а затем к получателю. S3aled только подписывает разрешения." width="100%"></p>

## Почти 150 настроек, программировать не нужно

<a href="../en/settings.md"><img src="../assets/ru/settings-hero.svg" alt="Почти 150 настроек, программировать не нужно: Профили, Автоматизации, Хранилища, Распределение, Вход компании, Письма" width="100%"></a>

Правила для каждой команды, автоматизации, файлы в нужном хранилище, вход с аккаунтом компании. Полный список открыт: сравните.

<p align="center"><a href="../en/settings.md"><b>Посмотреть настройки</b></a> · <a href="../en/all-settings.md"><b>Полный список</b></a></p>

## Установка

<img src="../assets/ru/install.svg" alt="На компьютере, арендованном сервере, NAS или без Docker" width="100%">

Установите [Docker](https://www.docker.com/products/docker-desktop) и откройте его один раз. Затем выполните команду для вашей системы:

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

Ответьте **1**, чтобы попробовать на этом компьютере. В конце появится ссылка: откройте её, чтобы создать первый аккаунт. Это всё.

| Ваша ситуация | Инструкция |
| --- | --- |
| Попробовать на своём компьютере | [Одна команда](../en/install.md#on-your-computer) |
| Открыть доступ другим, со своим доменом | [Сервер](../en/install.md#on-a-server-with-your-domain) · [Дома, не открывая порт](../en/install.md#at-home-through-cloudflare-tunnel) |
| У меня есть NAS | [Synology, QNAP и другие](../en/install.md#on-a-nas) |
| У меня уже есть прокси | [Caddy, nginx, Traefik](../en/install.md#behind-your-own-proxy) |
| Я не хочу использовать Docker | [Windows](../en/install.md#windows-without-docker) · [Linux](../en/install.md#linux-without-docker) |

## Подробнее

<details open>
<summary><b>🔒 Чего сервер никогда не видит</b></summary>
<br>
<img src="../assets/ru/encryption.svg" alt="Ключ создаётся в вашем браузере и передаётся в ссылке, после знака #" width="100%">

Шифрование включается по желанию, для каждой передачи отдельно. Без него тот, кто управляет сервером, может читать файлы. [От чего оно защищает, а от чего нет](../en/security.md).
</details>

<details>
<summary><b>🔁 Обрыв связи — не сбой передачи</b></summary>
<br>
<img src="../assets/ru/resume.svg" alt="При потере соединения передача ждёт, а потом продолжается с того же места" width="100%">
</details>

<details>
<summary><b>📥 Два способа получить файлы</b></summary>
<br>
<img src="../assets/ru/receive.svg" alt="По запросу файлов их присылают вам. Гостевая ссылка позволяет отправить файлы человеку без аккаунта." width="100%">
</details>

<details>
<summary><b>🗄️ Несколько хранилищ</b></summary>
<br>
<img src="../assets/ru/storage.svg" alt="Когда одно хранилище заполнено, подключается следующее" width="100%">
</details>

<details>
<summary><b>👥 Лимиты для каждого</b></summary>
<br>
<img src="../assets/ru/limits.svg" alt="Сервис, профиль, аккаунт, передача: действует самый строгий лимит" width="100%">
</details>

<details>
<summary><b>💾 Резервные копии, которые откроете только вы</b></summary>
<br>
<img src="../assets/ru/backup.svg" alt="База данных каждый день шифруется и копируется в отмеченные вами хранилища" width="100%">
</details>

## Состояние проекта

<img src="../assets/ru/status.svg" alt="Что уже работает и что будет дальше" width="100%">

> [!NOTE]
> S3aled — молодой проект, который делает один человек. Храните копии важных файлов в другом месте, как и с любым сервисом.

## Документация

Документация доступна на английском и французском языках.

| Знакомство | Запуск | Участие |
| --- | --- | --- |
| [Отправка и получение](../en/using.md) | [Установка](../en/install.md) | [Как помочь проекту](../../CONTRIBUTING.md) |
| [Как это работает](../en/how-it-works.md) | [Хранилища](../en/storage.md) · [Эл. почта](../en/email.md) | [Разработка](../en/develop.md) |
| [Безопасность](../en/security.md) | [Аккаунты](../en/accounts.md) · [Администрирование](../en/admin.md) | [Сообщить об уязвимости](../../SECURITY.md) |
| [Вопросы](../en/faq.md) | [Обновление и резервные копии](../en/maintain.md) | [Список изменений](../../CHANGELOG.md) |

## Лицензия

Код опубликован (*исходный код доступен*) по лицензии [PolyForm Noncommercial 1.0.0](../../LICENSE.md) с [дополнительными разрешениями](../../LICENSE-EXCEPTIONS.md). Силу имеют эти два файла на английском языке; картинка лишь кратко их пересказывает.

<img src="../assets/ru/licence.svg" alt="Бесплатно для личного использования, объединений, школ, государственных служб, а также компаний — для своих команд и обмена файлами с клиентами. Для продажи S3aled или сервиса на его основе нужно письменное соглашение." width="100%">

Чтобы запросить соглашение или услугу: [Bastian-Noel на GitHub](https://github.com/Bastian-Noel).
