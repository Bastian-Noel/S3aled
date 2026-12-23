<p align="center"><a href="../../README.md">English</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="README.pt.md">Português</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.ru.md">Русский</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.zh-Hans.md">简体中文</a> · <b>日本語</b></p>

<h1 align="center"><img src="../assets/ja/banner.svg" alt="S3aled：自分のサーバーから大きなファイルを送受信" width="100%"></h1>

<p align="center">
  <img alt="個人、学校、団体、組織内での利用は無料" src="https://img.shields.io/badge/%E5%80%8B%E4%BA%BA%E3%83%BB%E5%AD%A6%E6%A0%A1%E3%83%BB%E3%83%81%E3%83%BC%E3%83%A0-%E7%84%A1%E6%96%99-647c60?style=for-the-badge">
  <img alt="ブラウザ内で暗号化" src="https://img.shields.io/badge/%E6%9A%97%E5%8F%B7%E5%8C%96-%E3%83%96%E3%83%A9%E3%82%A6%E3%82%B6%E5%86%85-566f9a?style=for-the-badge">
  <img alt="Docker でインストール" src="https://img.shields.io/badge/Docker-%E3%82%B3%E3%83%9E%E3%83%B3%E3%83%891%E3%81%A4-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3、R2、MinIO、またはサーバーのディスク" src="https://img.shields.io/badge/%E3%82%B9%E3%83%88%E3%83%AC%E3%83%BC%E3%82%B8-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20%E3%83%87%E3%82%A3%E3%82%B9%E3%82%AF-626b66?style=flat-square">
  <img alt="SQLite または PostgreSQL" src="https://img.shields.io/badge/%E3%83%87%E3%83%BC%E3%82%BF%E3%83%99%E3%83%BC%E3%82%B9-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="ライセンス PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/%E3%83%A9%E3%82%A4%E3%82%BB%E3%83%B3%E3%82%B9-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>自分で運用できる、WeTransfer の代わりになるサービスです。</b><br>ファイルをドロップすると、リンクができます。ファイルはご自身のサーバーか S3 ストレージに保存され、相手はアカウントがなくても受け取れます。</p>

<p align="center">
  <a href="#インストール"><b>インストール</b></a> ·
  <a href="../en/using.md">送受信</a> ·
  <a href="../en/README.md">ドキュメント</a> ·
  <a href="../en/settings.md">設定</a> ·
  <a href="../en/security.md">セキュリティ</a> ·
  <a href="#ライセンス">ライセンス</a>
</p>

## できること

| | |
| --- | --- |
| 📦 **大きなファイル**<br>フォルダーごと送れます。標準では1ファイル最大 500 GiB です。 | 🔁 **中断しても再開**<br>ネットワークが切れると転送は待機し、その後続きから進みます。 |
| 🔒 **ブラウザ内で暗号化**<br>暗号化を選ぶと、サーバーが鍵を見ることはありません。 | 📥 **ファイルリクエスト**<br>ファイルを依頼すると、相手があなたのスペースにアップロードします。 |
| 🗄️ **自分のストレージ**<br>サーバーのディスク、Cloudflare R2、Amazon S3、MinIO。複数を併用することもできます。 | 👥 **アカウントと制限**<br>プロファイル、メールドメイン、会社のサインイン、2要素認証。 |
| ⏳ **リンクを管理**<br>有効期限、ダウンロード回数、パスワード、QRコード。 | 🌍 **14の言語**<br>訪問者にはブラウザの言語で表示されます。 |

<p align="center"><img src="../assets/ja/flow.svg" alt="ファイルはブラウザから直接ストレージへ送られ、そこから受信者に届きます。S3aled はアクセス許可に署名するだけです。" width="100%"></p>

## 約150の設定、プログラミング不要

<a href="../en/settings.md"><img src="../assets/ja/settings-hero.svg" alt="約150の設定、プログラミング不要：プロファイル、自動化、ストレージ、振り分け、会社アカウント、メール" width="100%"></a>

チームごとのルール、自動化、適切なストレージへの保存、会社アカウントでのサインイン。全リストを公開しています。ぜひ比べてください。

<p align="center"><a href="../en/settings.md"><b>設定を見る</b></a> · <a href="../en/all-settings.md"><b>全リスト</b></a></p>

## インストール

<img src="../assets/ja/install.svg" alt="パソコン、レンタルサーバー、NAS、または Docker なしで" width="100%">

[Docker](https://www.docker.com/products/docker-desktop) をインストールし、一度開いてください。次に、お使いのシステム用のコマンドを実行します。

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

このパソコンで試すには **1** と答えてください。最後にリンクが表示されます。開いて最初のアカウントを作成してください。これで完了です。

| 状況 | ガイド |
| --- | --- |
| 自分のパソコンで試したい | [コマンド1つ](../en/install.md#on-your-computer) |
| 自分のドメインで他の人にも公開したい | [サーバー](../en/install.md#on-a-server-with-your-domain) · [自宅で、ポートを開けずに](../en/install.md#at-home-through-cloudflare-tunnel) |
| NAS がある | [Synology、QNAP など](../en/install.md#on-a-nas) |
| すでにプロキシがある | [Caddy、nginx、Traefik](../en/install.md#behind-your-own-proxy) |
| Docker を使いたくない | [Windows](../en/install.md#windows-without-docker) · [Linux](../en/install.md#linux-without-docker) |

## もう少し詳しく

<details open>
<summary><b>🔒 サーバーに決して見えないもの</b></summary>
<br>
<img src="../assets/ja/encryption.svg" alt="鍵はブラウザで作られ、リンクの # より後ろに入って相手に渡ります" width="100%">

暗号化するかどうかは、転送ごとに選びます。暗号化しない場合、サーバーの運用者はファイルを読めます。[暗号化で防げることと防げないこと](../en/security.md)。
</details>

<details>
<summary><b>🔁 中断は失敗ではありません</b></summary>
<br>
<img src="../assets/ja/resume.svg" alt="接続が切れると転送は待機し、止まったところから再開します" width="100%">
</details>

<details>
<summary><b>📥 2つの受け取り方</b></summary>
<br>
<img src="../assets/ja/receive.svg" alt="ファイルリクエストでは、あなたにファイルが届きます。ゲストリンクでは、アカウントのない人がファイルを送れます。" width="100%">
</details>

<details>
<summary><b>🗄️ 複数のストレージ</b></summary>
<br>
<img src="../assets/ja/storage.svg" alt="あるストレージがいっぱいになると、次のストレージが引き継ぎます" width="100%">
</details>

<details>
<summary><b>👥 一人ひとりの上限</b></summary>
<br>
<img src="../assets/ja/limits.svg" alt="サービス、プロファイル、アカウント、転送のうち、最も厳しい上限が適用されます" width="100%">
</details>

<details>
<summary><b>💾 自分だけが開けるバックアップ</b></summary>
<br>
<img src="../assets/ja/backup.svg" alt="データベースは毎日暗号化され、選んだストレージにコピーされます" width="100%">
</details>

## プロジェクトの現状

<img src="../assets/ja/status.svg" alt="今できることと、今後の予定" width="100%">

> [!NOTE]
> S3aled はまだ新しく、一人で開発されています。どのサービスでもそうですが、大切なファイルの控えは別の場所にも保管してください。

## ドキュメント

ドキュメントは英語とフランス語で提供しています。

| 知る | 運用する | 参加する |
| --- | --- | --- |
| [送受信](../en/using.md) | [インストール](../en/install.md) | [開発への協力](../../CONTRIBUTING.md) |
| [仕組み](../en/how-it-works.md) | [ストレージ](../en/storage.md) · [メール](../en/email.md) | [開発](../en/develop.md) |
| [セキュリティ](../en/security.md) | [アカウント](../en/accounts.md) · [管理](../en/admin.md) | [脆弱性の報告](../../SECURITY.md) |
| [よくある質問](../en/faq.md) | [更新とバックアップ](../en/maintain.md) | [変更履歴](../../CHANGELOG.md) |

## ライセンス

コードは公開されています（*ソースコード利用可能*）。ライセンスは [PolyForm Noncommercial 1.0.0](../../LICENSE.md) で、[追加の許可](../../LICENSE-EXCEPTIONS.md)があります。英語で書かれたこの2つのファイルが正式な定めで、図はその要約です。

<img src="../assets/ja/licence.svg" alt="個人利用、団体、学校、公共サービス、そして社内チームや顧客とのやり取りに使う企業は無料です。S3aled やそれを使ったサービスを販売するには、書面による合意が必要です。" width="100%">

合意やサービスのご依頼は [GitHub の Bastian-Noel](https://github.com/Bastian-Noel) まで。
