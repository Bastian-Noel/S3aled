<p align="center"><a href="../../README.md">English</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="README.pt.md">Português</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.ru.md">Русский</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.id.md">Bahasa Indonesia</a> · <b>简体中文</b> · <a href="README.ja.md">日本語</a></p>

<h1 align="center"><img src="../assets/zh-Hans/banner.svg" alt="S3aled：用你自己的服务器收发大文件" width="100%"></h1>

<p align="center">
  <img alt="个人、学校、社团和单位内部使用免费" src="https://img.shields.io/badge/%E4%B8%AA%E4%BA%BA%E3%80%81%E5%AD%A6%E6%A0%A1%E3%80%81%E5%9B%A2%E9%98%9F-%E5%85%8D%E8%B4%B9-647c60?style=for-the-badge">
  <img alt="在浏览器中加密" src="https://img.shields.io/badge/%E5%8A%A0%E5%AF%86-%E5%9C%A8%E6%B5%8F%E8%A7%88%E5%99%A8%E4%B8%AD-566f9a?style=for-the-badge">
  <img alt="使用 Docker 安装" src="https://img.shields.io/badge/Docker-%E4%B8%80%E6%9D%A1%E5%91%BD%E4%BB%A4-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3、R2、MinIO 或服务器磁盘" src="https://img.shields.io/badge/%E5%AD%98%E5%82%A8-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20%E7%A3%81%E7%9B%98-626b66?style=flat-square">
  <img alt="SQLite 或 PostgreSQL" src="https://img.shields.io/badge/%E6%95%B0%E6%8D%AE%E5%BA%93-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="PolyForm Noncommercial 1.0.0 许可证" src="https://img.shields.io/badge/%E8%AE%B8%E5%8F%AF%E8%AF%81-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>可自行部署的 WeTransfer 替代方案。</b><br>放入文件，拿到链接。文件保存在你的服务器或你自己的 S3 存储中，对方无需账户。</p>

<p align="center">
  <a href="#安装"><b>安装</b></a> ·
  <a href="../en/using.md">发送与接收</a> ·
  <a href="../en/README.md">文档</a> ·
  <a href="../en/settings.md">设置</a> ·
  <a href="../en/security.md">安全</a> ·
  <a href="#许可证">许可证</a>
</p>

## 功能

| | |
| --- | --- |
| 📦 **大文件**<br>支持整个文件夹，默认每个文件最大 500 GiB。 | 🔁 **中断后继续**<br>网络断开时，传输会等待，然后接着进行。 |
| 🔒 **在浏览器中加密**<br>如果你选择加密，服务器永远看不到密钥。 | 📥 **文件请求**<br>向别人索取文件：对方把文件放进你的空间。 |
| 🗄️ **你自己的存储**<br>服务器磁盘、Cloudflare R2、Amazon S3、MinIO，或同时使用多个。 | 👥 **账户与限制**<br>账户方案、邮箱域名、公司登录、双重验证。 |
| ⏳ **链接可控**<br>截止日期、下载次数、密码、二维码。 | 🌍 **14 种语言**<br>每位访客看到的是其浏览器的语言。 |

<p align="center"><img src="../assets/zh-Hans/flow.svg" alt="文件从你的浏览器直接进入你的存储，再到收件人。S3aled 只负责签发访问许可。" width="100%"></p>

## 近150项设置，无需编程

<a href="../en/settings.md"><img src="../assets/zh-Hans/settings-hero.svg" alt="近150项设置，无需编程：配置档案、自动化、存储、分配、企业登录、邮件" width="100%"></a>

为每个团队设定规则、自动化、将文件存到合适的位置、使用企业账户登录。完整列表公开，欢迎比较。

<p align="center"><a href="../en/settings.md"><b>查看设置</b></a> · <a href="../en/all-settings.md"><b>完整列表</b></a></p>

## 安装

<img src="../assets/zh-Hans/install.svg" alt="装在电脑、租用的服务器或 NAS 上，也可以不用 Docker" width="100%">

安装 [Docker](https://www.docker.com/products/docker-desktop) 并打开一次。然后运行适用于您系统的命令：

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

输入 **1** 即可在这台电脑上试用。最后会显示一个链接：打开它创建第一个账户。这样就完成了。

| 你的情况 | 指南 |
| --- | --- |
| 在我的电脑上试用 | [一条命令](../en/install.md#on-your-computer) |
| 用我的域名开放给他人使用 | [服务器](../en/install.md#on-a-server-with-your-domain) · [放在家里，无需开放端口](../en/install.md#at-home-through-cloudflare-tunnel) |
| 我有一台 NAS | [Synology、QNAP 等](../en/install.md#on-a-nas) |
| 我已经有代理服务器 | [Caddy、nginx、Traefik](../en/install.md#behind-your-own-proxy) |
| 我不想用 Docker | [Windows](../en/install.md#windows-without-docker) · [Linux](../en/install.md#linux-without-docker) |

## 进一步了解

<details open>
<summary><b>🔒 服务器永远看不到的内容</b></summary>
<br>
<img src="../assets/zh-Hans/encryption.svg" alt="密钥在你的浏览器中生成，放在链接里 # 之后传递" width="100%">

是否加密由你决定，每次传输单独选择。如果不加密，运营服务器的人可以读取文件。[它能防什么，不能防什么](../en/security.md)。
</details>

<details>
<summary><b>🔁 中断不等于失败</b></summary>
<br>
<img src="../assets/zh-Hans/resume.svg" alt="连接断开时传输会等待，之后从停下的地方继续" width="100%">
</details>

<details>
<summary><b>📥 两种接收方式</b></summary>
<br>
<img src="../assets/zh-Hans/receive.svg" alt="文件请求让别人把文件发给你。访客链接让没有账户的人发送文件。" width="100%">
</details>

<details>
<summary><b>🗄️ 多个存储</b></summary>
<br>
<img src="../assets/zh-Hans/storage.svg" alt="一个存储满了，下一个接着用" width="100%">
</details>

<details>
<summary><b>👥 每个人都有限额</b></summary>
<br>
<img src="../assets/zh-Hans/limits.svg" alt="整个服务、账户方案、账户、单次传输：以最严格的限制为准" width="100%">
</details>

<details>
<summary><b>💾 只有你能打开的备份</b></summary>
<br>
<img src="../assets/zh-Hans/backup.svg" alt="数据库每天加密，并复制到你勾选的存储" width="100%">
</details>

## 项目现状

<img src="../assets/zh-Hans/status.svg" alt="已经可用的功能和接下来的计划" width="100%">

> [!NOTE]
> S3aled 还很年轻，由一个人开发。和使用任何服务一样，请在别处保留重要文件的副本。

## 文档

文档提供英文版和法文版。

| 了解 | 运行 | 参与 |
| --- | --- | --- |
| [发送与接收](../en/using.md) | [安装](../en/install.md) | [参与贡献](../../CONTRIBUTING.md) |
| [工作原理](../en/how-it-works.md) | [存储](../en/storage.md) · [邮件](../en/email.md) | [开发](../en/develop.md) |
| [安全](../en/security.md) | [账户](../en/accounts.md) · [管理后台](../en/admin.md) | [报告安全漏洞](../../SECURITY.md) |
| [常见问题](../en/faq.md) | [更新与备份](../en/maintain.md) | [更新日志](../../CHANGELOG.md) |

## 许可证

代码是公开的（*源代码可用*），采用 [PolyForm Noncommercial 1.0.0](../../LICENSE.md) 许可证，并附有[额外许可](../../LICENSE-EXCEPTIONS.md)。以这两个英文文件为准；图片只是概括。

<img src="../assets/zh-Hans/licence.svg" alt="个人使用、社团、学校、公共服务机构免费；企业供内部团队使用以及与客户交换文件也免费。出售 S3aled 或基于它的服务需要书面协议。" width="100%">

如需签订协议或购买服务，请联系 [GitHub 上的 Bastian-Noel](https://github.com/Bastian-Noel)。
