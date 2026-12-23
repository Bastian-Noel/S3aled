<p align="center"><a href="../../README.md">English</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <b>Português</b> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.ru.md">Русский</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.zh-Hans.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h1 align="center"><img src="../assets/pt/banner.svg" alt="S3aled: envie e receba arquivos grandes, do seu próprio servidor" width="100%"></h1>

<p align="center">
  <img alt="Grátis para uso pessoal, uma escola, uma associação ou uma equipe" src="https://img.shields.io/badge/Pessoas%2C%20escolas%2C%20equipes-gr%C3%A1tis-647c60?style=for-the-badge">
  <img alt="Criptografado no navegador" src="https://img.shields.io/badge/Criptografia-no%20navegador-566f9a?style=for-the-badge">
  <img alt="Instala com Docker" src="https://img.shields.io/badge/Docker-um%20comando-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3, R2, MinIO ou disco do servidor" src="https://img.shields.io/badge/armazenamento-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20disco-626b66?style=flat-square">
  <img alt="SQLite ou PostgreSQL" src="https://img.shields.io/badge/banco%20de%20dados-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="Licença PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/licen%C3%A7a-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>Uma alternativa ao WeTransfer para hospedar você mesmo.</b><br>Envie seus arquivos e receba um link. Eles ficam no seu servidor ou no seu próprio armazenamento S3, e a pessoa do outro lado não precisa de conta.</p>

<p align="center">
  <a href="#instalar"><b>Instalar</b></a> ·
  <a href="../en/using.md">Enviar e receber</a> ·
  <a href="../en/README.md">Documentação</a> ·
  <a href="../en/settings.md">Ajustes</a> ·
  <a href="../en/security.md">Segurança</a> ·
  <a href="#licença">Licença</a>
</p>

## O que ele faz

| | |
| --- | --- |
| 📦 **Arquivos grandes**<br>Pastas inteiras, até 500 GiB por arquivo por padrão. | 🔁 **Retoma após uma queda**<br>A rede cai, o envio espera e depois continua. |
| 🔒 **Criptografia no navegador**<br>Se você escolher, o servidor nunca vê a chave. | 📥 **Solicitações de arquivos**<br>Peça arquivos: eles chegam no seu espaço. |
| 🗄️ **Seu armazenamento**<br>Disco do servidor, Cloudflare R2, Amazon S3, MinIO, ou vários ao mesmo tempo. | 👥 **Contas e limites**<br>Perfis, domínios de e-mail, login da empresa, autenticação em duas etapas. |
| ⏳ **Links sob controle**<br>Data de validade, número de downloads, senha, QR code. | 🌍 **14 idiomas**<br>Cada visitante vê o do seu navegador. |

<p align="center"><img src="../assets/pt/flow.svg" alt="Os arquivos vão direto do seu navegador para o seu armazenamento e depois para o destinatário. O S3aled só assina as autorizações." width="100%"></p>

## Quase 150 ajustes, nada para programar

<a href="../en/settings.md"><img src="../assets/pt/settings-hero.svg" alt="Quase 150 ajustes, nada para programar: Perfis, Automações, Armazenamentos, Distribuição, Login da empresa, E-mails" width="100%"></a>

Regras para cada equipe, automações, arquivos guardados no lugar certo, login com a conta da empresa. A lista completa é pública: compare.

<p align="center"><a href="../en/settings.md"><b>Ver os ajustes</b></a> · <a href="../en/all-settings.md"><b>A lista completa</b></a></p>

## Instalar

<img src="../assets/pt/install.svg" alt="Em um computador, um servidor alugado, um NAS ou sem Docker" width="100%">

Instale o [Docker](https://www.docker.com/products/docker-desktop) e abra-o uma vez. Depois execute o comando do seu sistema:

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

Responda **1** para experimentar neste computador. No final aparece um link: abra-o para criar a primeira conta. É só isso.

| Sua situação | Guia |
| --- | --- |
| Testar no meu computador | [Um comando](../en/install.md#on-your-computer) |
| Abrir para outras pessoas, com meu domínio | [Servidor](../en/install.md#on-a-server-with-your-domain) · [Em casa, sem abrir portas](../en/install.md#at-home-through-cloudflare-tunnel) |
| Tenho um NAS | [Synology, QNAP e outros](../en/install.md#on-a-nas) |
| Já tenho um proxy | [Caddy, nginx, Traefik](../en/install.md#behind-your-own-proxy) |
| Não quero Docker | [Windows](../en/install.md#windows-without-docker) · [Linux](../en/install.md#linux-without-docker) |

## Mais de perto

<details open>
<summary><b>🔒 O que o servidor nunca vê</b></summary>
<br>
<img src="../assets/pt/encryption.svg" alt="A chave é criada no seu navegador e vai no link, depois do #" width="100%">

A criptografia é uma escolha feita a cada envio. Sem ela, quem administra o servidor pode ler os arquivos. [Do que ela protege e do que não protege](../en/security.md).
</details>

<details>
<summary><b>🔁 Uma queda não é uma falha</b></summary>
<br>
<img src="../assets/pt/resume.svg" alt="O envio espera quando a conexão cai e depois retoma de onde parou" width="100%">
</details>

<details>
<summary><b>📥 Duas formas de receber</b></summary>
<br>
<img src="../assets/pt/receive.svg" alt="Uma solicitação traz arquivos para você. Um link de convidado permite que uma pessoa sem conta envie arquivos." width="100%">
</details>

<details>
<summary><b>🗄️ Vários armazenamentos</b></summary>
<br>
<img src="../assets/pt/storage.svg" alt="Quando um armazenamento enche, o próximo assume" width="100%">
</details>

<details>
<summary><b>👥 Limites para cada um</b></summary>
<br>
<img src="../assets/pt/limits.svg" alt="O serviço, o perfil, a conta, o envio: vale o limite mais restrito" width="100%">
</details>

<details>
<summary><b>💾 Backups que só você pode abrir</b></summary>
<br>
<img src="../assets/pt/backup.svg" alt="O banco de dados é criptografado todo dia e copiado para os armazenamentos que você marcar" width="100%">
</details>

## Situação do projeto

<img src="../assets/pt/status.svg" alt="O que funciona e o que vem depois" width="100%">

> [!NOTE]
> O S3aled é jovem e feito por uma só pessoa. Guarde em outro lugar uma cópia dos arquivos importantes, como em qualquer serviço.

## Documentação

A documentação está em inglês e em francês.

| Conhecer | Colocar no ar | Participar |
| --- | --- | --- |
| [Enviar e receber](../en/using.md) | [Instalar](../en/install.md) | [Contribuir](../../CONTRIBUTING.md) |
| [Funcionamento](../en/how-it-works.md) | [Armazenamento](../en/storage.md) · [E-mails](../en/email.md) | [Desenvolver](../en/develop.md) |
| [Segurança](../en/security.md) | [Contas](../en/accounts.md) · [Administração](../en/admin.md) | [Relatar uma falha de segurança](../../SECURITY.md) |
| [Perguntas](../en/faq.md) | [Atualizar e fazer backup](../en/maintain.md) | [Mudanças](../../CHANGELOG.md) |

## Licença

O código é público (*código-fonte disponível*), sob a [PolyForm Noncommercial 1.0.0](../../LICENSE.md) com [permissões adicionais](../../LICENSE-EXCEPTIONS.md). Esses dois arquivos, em inglês, são os que valem; a imagem os resume.

<img src="../assets/pt/licence.svg" alt="Grátis para uso pessoal, uma associação, uma escola, um serviço público e uma empresa para suas equipes e seus clientes. Vender o S3aled ou um serviço baseado nele exige um acordo escrito." width="100%">

Para pedir um acordo ou um serviço: [Bastian-Noel no GitHub](https://github.com/Bastian-Noel).
