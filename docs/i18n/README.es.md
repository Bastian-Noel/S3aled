<p align="center"><a href="../../README.md">English</a> · <a href="README.fr.md">Français</a> · <b>Español</b> · <a href="README.pt.md">Português</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.ru.md">Русский</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.zh-Hans.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h1 align="center"><img src="../assets/es/banner.svg" alt="S3aled: envíe y reciba archivos grandes desde su propio servidor" width="100%"></h1>

<p align="center">
  <img alt="Gratis para uso personal, una escuela, una asociación o un equipo" src="https://img.shields.io/badge/Particulares%2C%20escuelas%2C%20equipos-gratis-647c60?style=for-the-badge">
  <img alt="Cifrado en el navegador" src="https://img.shields.io/badge/Cifrado-en%20el%20navegador-566f9a?style=for-the-badge">
  <img alt="Se instala con Docker" src="https://img.shields.io/badge/Docker-un%20comando-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3, R2, MinIO o disco del servidor" src="https://img.shields.io/badge/almacenamiento-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20disco-626b66?style=flat-square">
  <img alt="SQLite o PostgreSQL" src="https://img.shields.io/badge/base%20de%20datos-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="Licencia PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/licencia-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>Una alternativa a WeTransfer que aloja usted mismo.</b><br>Suba sus archivos y obtenga un enlace. Se quedan en su servidor o en su propio almacenamiento S3, y la persona al otro lado no necesita ninguna cuenta.</p>

<p align="center">
  <a href="#instalar"><b>Instalar</b></a> ·
  <a href="../en/using.md">Enviar y recibir</a> ·
  <a href="../en/README.md">Documentación</a> ·
  <a href="../en/settings.md">Ajustes</a> ·
  <a href="../en/security.md">Seguridad</a> ·
  <a href="#licencia">Licencia</a>
</p>

## Qué hace

| | |
| --- | --- |
| 📦 **Archivos grandes**<br>Carpetas enteras, hasta 500 GiB por archivo de forma predeterminada. | 🔁 **Sigue tras un corte**<br>Si cae la red, el envío espera y luego continúa. |
| 🔒 **Cifrado en el navegador**<br>Si usted lo elige, el servidor nunca ve la clave. | 📥 **Solicitudes de archivos**<br>Pida archivos: se depositan en su espacio. |
| 🗄️ **Su almacenamiento**<br>Disco del servidor, Cloudflare R2, Amazon S3, MinIO, o varios a la vez. | 👥 **Cuentas y límites**<br>Perfiles, dominios de correo, inicio de sesión de empresa, autenticación en dos pasos. |
| ⏳ **Enlaces bajo control**<br>Fecha de caducidad, número de descargas, contraseña, código QR. | 🌍 **14 idiomas**<br>Cada visitante ve el de su navegador. |

<p align="center"><img src="../assets/es/flow.svg" alt="Los archivos van directamente de su navegador a su almacenamiento y luego a su destinatario. S3aled solo firma las autorizaciones." width="100%"></p>

## Casi 150 ajustes, nada que programar

<a href="../en/settings.md"><img src="../assets/es/settings-hero.svg" alt="Casi 150 ajustes, nada que programar: Perfiles, Automatizaciones, Almacenamientos, Reparto, Acceso de empresa, Correos" width="100%"></a>

Reglas para cada equipo, automatizaciones, archivos guardados en el lugar correcto, acceso con la cuenta de la empresa. La lista completa es pública: compare.

<p align="center"><a href="../en/settings.md"><b>Ver los ajustes</b></a> · <a href="../en/all-settings.md"><b>La lista completa</b></a></p>

## Instalar

<img src="../assets/es/install.svg" alt="En un ordenador, un servidor alquilado, un NAS o sin Docker" width="100%">

Instale [Docker](https://www.docker.com/products/docker-desktop) y ábralo una vez. Después ejecute el comando de su sistema:

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

Responda **1** para probarlo en este ordenador. Al final aparece un enlace: ábralo para crear la primera cuenta. Eso es todo.

| Su situación | Guía |
| --- | --- |
| Probarlo en mi ordenador | [Un comando](../en/install.md#on-your-computer) |
| Abrirlo a otras personas, con mi dominio | [Servidor](../en/install.md#on-a-server-with-your-domain) · [En casa, sin abrir puertos](../en/install.md#at-home-through-cloudflare-tunnel) |
| Tengo un NAS | [Synology, QNAP y otros](../en/install.md#on-a-nas) |
| Ya tengo un proxy | [Caddy, nginx, Traefik](../en/install.md#behind-your-own-proxy) |
| No quiero Docker | [Windows](../en/install.md#windows-without-docker) · [Linux](../en/install.md#linux-without-docker) |

## Más de cerca

<details open>
<summary><b>🔒 Lo que el servidor nunca ve</b></summary>
<br>
<img src="../assets/es/encryption.svg" alt="La clave se crea en su navegador y viaja en el enlace, después del #" width="100%">

El cifrado es opcional y se decide en cada envío. Sin él, quien administra el servidor puede leer los archivos. [De qué protege y de qué no protege](../en/security.md).
</details>

<details>
<summary><b>🔁 Un corte no es un fallo</b></summary>
<br>
<img src="../assets/es/resume.svg" alt="El envío espera cuando se pierde la conexión y luego sigue donde se quedó" width="100%">
</details>

<details>
<summary><b>📥 Dos formas de recibir</b></summary>
<br>
<img src="../assets/es/receive.svg" alt="Una solicitud le trae archivos. Un enlace de invitado permite a una persona sin cuenta enviarlos." width="100%">
</details>

<details>
<summary><b>🗄️ Varios almacenamientos</b></summary>
<br>
<img src="../assets/es/storage.svg" alt="Cuando un almacenamiento está lleno, el siguiente toma el relevo" width="100%">
</details>

<details>
<summary><b>👥 Límites para cada uno</b></summary>
<br>
<img src="../assets/es/limits.svg" alt="El servicio, el perfil, la cuenta, el envío: gana el límite más estricto" width="100%">
</details>

<details>
<summary><b>💾 Copias de seguridad que solo usted puede abrir</b></summary>
<br>
<img src="../assets/es/backup.svg" alt="La base de datos se cifra cada día y se copia en los almacenamientos que usted marque" width="100%">
</details>

## Estado del proyecto

<img src="../assets/es/status.svg" alt="Lo que funciona y lo que viene después" width="100%">

> [!NOTE]
> S3aled es joven y lo desarrolla una sola persona. Guarde en otro lugar una copia de los archivos importantes, como con cualquier servicio.

## Documentación

La documentación está en inglés y en francés.

| Descubrir | Poner en marcha | Participar |
| --- | --- | --- |
| [Enviar y recibir](../en/using.md) | [Instalar](../en/install.md) | [Contribuir](../../CONTRIBUTING.md) |
| [Funcionamiento](../en/how-it-works.md) | [Almacenamiento](../en/storage.md) · [Correos](../en/email.md) | [Desarrollar](../en/develop.md) |
| [Seguridad](../en/security.md) | [Cuentas](../en/accounts.md) · [Administración](../en/admin.md) | [Informar de una vulnerabilidad](../../SECURITY.md) |
| [Preguntas](../en/faq.md) | [Actualizar y hacer copias](../en/maintain.md) | [Cambios](../../CHANGELOG.md) |

## Licencia

El código es público (*código fuente disponible*), bajo [PolyForm Noncommercial 1.0.0](../../LICENSE.md) con [permisos adicionales](../../LICENSE-EXCEPTIONS.md). Estos dos archivos, en inglés, son los que tienen validez; la imagen los resume.

<img src="../assets/es/licence.svg" alt="Gratis para uso personal, una asociación, una escuela, un servicio público y una empresa para sus equipos y sus clientes. Vender S3aled o un servicio basado en él requiere un acuerdo escrito." width="100%">

Para pedir un acuerdo o un servicio: [Bastian-Noel en GitHub](https://github.com/Bastian-Noel).
