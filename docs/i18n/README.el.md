<p align="center"><a href="../../README.md">English</a> · <a href="README.fr.md">Français</a> · <a href="README.es.md">Español</a> · <a href="README.pt.md">Português</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.ru.md">Русский</a> · <b>Ελληνικά</b> · <a href="README.hi.md">हिन्दी</a> · <a href="README.bn.md">বাংলা</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.zh-Hans.md">简体中文</a> · <a href="README.ja.md">日本語</a></p>

<h1 align="center"><img src="../assets/el/banner.svg" alt="S3aled: στείλτε και λάβετε μεγάλα αρχεία, από τον δικό σας διακομιστή" width="100%"></h1>

<p align="center">
  <img alt="Δωρεάν για προσωπική χρήση, σχολεία, συλλόγους και εσωτερική χρήση" src="https://img.shields.io/badge/%CE%99%CE%B4%CE%B9%CF%8E%CF%84%CE%B5%CF%82%2C%20%CF%83%CF%87%CE%BF%CE%BB%CE%B5%CE%AF%CE%B1%2C%20%CE%BF%CE%BC%CE%AC%CE%B4%CE%B5%CF%82-%CE%B4%CF%89%CF%81%CE%B5%CE%AC%CE%BD-647c60?style=for-the-badge">
  <img alt="Κρυπτογράφηση στο πρόγραμμα περιήγησης" src="https://img.shields.io/badge/%CE%9A%CF%81%CF%85%CF%80%CF%84%CE%BF%CE%B3%CF%81%CE%AC%CF%86%CE%B7%CF%83%CE%B7-%CF%83%CF%84%CE%BF%20%CF%80%CF%81%CF%8C%CE%B3%CF%81%CE%B1%CE%BC%CE%BC%CE%B1%20%CF%80%CE%B5%CF%81%CE%B9%CE%AE%CE%B3%CE%B7%CF%83%CE%B7%CF%82-566f9a?style=for-the-badge">
  <img alt="Εγκαθίσταται με Docker" src="https://img.shields.io/badge/Docker-%CE%BC%CE%AF%CE%B1%20%CE%B5%CE%BD%CF%84%CE%BF%CE%BB%CE%AE-a8706b?style=for-the-badge&logo=docker&logoColor=white">
</p>
<p align="center">
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22-626b66?style=flat-square">
  <img alt="S3, R2, MinIO ή δίσκος του διακομιστή" src="https://img.shields.io/badge/%CE%B1%CF%80%CE%BF%CE%B8%CE%AE%CE%BA%CE%B5%CF%85%CF%83%CE%B7-S3%20%C2%B7%20R2%20%C2%B7%20MinIO%20%C2%B7%20%CE%B4%CE%AF%CF%83%CE%BA%CE%BF%CF%82-626b66?style=flat-square">
  <img alt="SQLite ή PostgreSQL" src="https://img.shields.io/badge/%CE%B2%CE%AC%CF%83%CE%B7%20%CE%B4%CE%B5%CE%B4%CE%BF%CE%BC%CE%AD%CE%BD%CF%89%CE%BD-SQLite%20%C2%B7%20PostgreSQL-626b66?style=flat-square">
  <img alt="Άδεια PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/%CE%AC%CE%B4%CE%B5%CE%B9%CE%B1-PolyForm%20Noncommercial%201.0.0-626b66?style=flat-square">
</p>

<p align="center"><b>Μια εναλλακτική του WeTransfer, στον δικό σας διακομιστή.</b><br>Αφήστε τα αρχεία σας και πάρτε έναν σύνδεσμο. Τα αρχεία μένουν στον διακομιστή σας ή στον δικό σας χώρο S3, και το άτομο στην άλλη άκρη δεν χρειάζεται λογαριασμό.</p>

<p align="center">
  <a href="#εγκατάσταση"><b>Εγκατάσταση</b></a> ·
  <a href="../en/using.md">Αποστολή και παραλαβή</a> ·
  <a href="../en/README.md">Τεκμηρίωση</a> ·
  <a href="../en/settings.md">Ρυθμίσεις</a> ·
  <a href="../en/security.md">Ασφάλεια</a> ·
  <a href="#άδεια">Άδεια</a>
</p>

## Τι κάνει

| | |
| --- | --- |
| 📦 **Μεγάλα αρχεία**<br>Ολόκληροι φάκελοι, έως 500 GiB ανά αρχείο από προεπιλογή. | 🔁 **Συνεχίζει μετά από διακοπή**<br>Πέφτει το δίκτυο, η αποστολή περιμένει και μετά συνεχίζει. |
| 🔒 **Κρυπτογράφηση στο πρόγραμμα περιήγησης**<br>Αν την επιλέξετε, ο διακομιστής δεν βλέπει ποτέ το κλειδί. | 📥 **Αιτήματα αρχείων**<br>Ζητήστε αρχεία: τα καταθέτουν στον χώρο σας. |
| 🗄️ **Ο δικός σας χώρος αποθήκευσης**<br>Δίσκος διακομιστή, Cloudflare R2, Amazon S3, MinIO ή πολλοί μαζί. | 👥 **Λογαριασμοί και όρια**<br>Προφίλ, τομείς e-mail, εταιρική σύνδεση, έλεγχος ταυτότητας δύο παραγόντων. |
| ⏳ **Σύνδεσμοι υπό έλεγχο**<br>Ημερομηνία λήξης, αριθμός λήψεων, κωδικός πρόσβασης, κωδικός QR. | 🌍 **14 γλώσσες**<br>Κάθε επισκέπτης βλέπει τη γλώσσα του προγράμματος περιήγησής του. |

<p align="center"><img src="../assets/el/flow.svg" alt="Τα αρχεία πηγαίνουν κατευθείαν από το πρόγραμμα περιήγησής σας στον χώρο αποθήκευσής σας και μετά στον παραλήπτη. Το S3aled απλώς υπογράφει τις άδειες πρόσβασης." width="100%"></p>

## Σχεδόν 150 ρυθμίσεις, χωρίς προγραμματισμό

<a href="../en/settings.md"><img src="../assets/el/settings-hero.svg" alt="Σχεδόν 150 ρυθμίσεις, χωρίς προγραμματισμό: Προφίλ, Αυτοματισμοί, Αποθήκευση, Κατανομή, Εταιρική σύνδεση, Email" width="100%"></a>

Κανόνες για κάθε ομάδα, αυτοματισμοί, αρχεία στον σωστό χώρο, σύνδεση με τον εταιρικό λογαριασμό. Η πλήρης λίστα είναι δημόσια: συγκρίνετε.

<p align="center"><a href="../en/settings.md"><b>Δείτε τις ρυθμίσεις</b></a> · <a href="../en/all-settings.md"><b>Η πλήρης λίστα</b></a></p>

## Εγκατάσταση

<img src="../assets/el/install.svg" alt="Σε υπολογιστή, νοικιασμένο διακομιστή, NAS ή χωρίς Docker" width="100%">

Εγκαταστήστε το [Docker](https://www.docker.com/products/docker-desktop) και ανοίξτε το μία φορά. Έπειτα εκτελέστε την εντολή για το σύστημά σας:

**Windows** (PowerShell)
```powershell
irm https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.ps1 | iex
```
**macOS, Linux**
```sh
curl -fsSL https://raw.githubusercontent.com/Bastian-Noel/S3aled/main/install/install.sh | sh
```

Απαντήστε **1** για να το δοκιμάσετε σε αυτόν τον υπολογιστή. Στο τέλος εμφανίζεται ένας σύνδεσμος: ανοίξτε τον για να δημιουργήσετε τον πρώτο λογαριασμό. Αυτό είναι όλο.

| Η περίπτωσή σας | Οδηγός |
| --- | --- |
| Δοκιμή στον υπολογιστή μου | [Μία εντολή](../en/install.md#on-your-computer) |
| Πρόσβαση και για άλλους, με τον δικό μου τομέα | [Διακομιστής](../en/install.md#on-a-server-with-your-domain) · [Στο σπίτι, χωρίς να ανοίξω θύρα](../en/install.md#at-home-through-cloudflare-tunnel) |
| Έχω NAS | [Synology, QNAP και άλλα](../en/install.md#on-a-nas) |
| Έχω ήδη proxy | [Caddy, nginx, Traefik](../en/install.md#behind-your-own-proxy) |
| Δεν θέλω Docker | [Windows](../en/install.md#windows-without-docker) · [Linux](../en/install.md#linux-without-docker) |

## Πιο αναλυτικά

<details open>
<summary><b>🔒 Τι δεν βλέπει ποτέ ο διακομιστής</b></summary>
<br>
<img src="../assets/el/encryption.svg" alt="Το κλειδί δημιουργείται στο πρόγραμμα περιήγησής σας και ταξιδεύει μέσα στον σύνδεσμο, μετά το #" width="100%">

Η κρυπτογράφηση είναι επιλογή, που γίνεται για κάθε αποστολή. Χωρίς αυτήν, όποιος διαχειρίζεται τον διακομιστή μπορεί να διαβάσει τα αρχεία. [Από τι προστατεύει και από τι όχι](../en/security.md).
</details>

<details>
<summary><b>🔁 Η διακοπή δεν είναι αποτυχία</b></summary>
<br>
<img src="../assets/el/resume.svg" alt="Η αποστολή περιμένει όταν χαθεί η σύνδεση και μετά συνεχίζει από εκεί που σταμάτησε" width="100%">
</details>

<details>
<summary><b>📥 Δύο τρόποι παραλαβής</b></summary>
<br>
<img src="../assets/el/receive.svg" alt="Με ένα αίτημα αρχείων, τα αρχεία έρχονται σε εσάς. Με έναν σύνδεσμο επισκέπτη, κάποιος χωρίς λογαριασμό μπορεί να στείλει αρχεία." width="100%">
</details>

<details>
<summary><b>🗄️ Πολλοί χώροι αποθήκευσης</b></summary>
<br>
<img src="../assets/el/storage.svg" alt="Όταν ένας χώρος αποθήκευσης γεμίσει, αναλαμβάνει ο επόμενος" width="100%">
</details>

<details>
<summary><b>👥 Όρια για τον καθένα</b></summary>
<br>
<img src="../assets/el/limits.svg" alt="Η υπηρεσία, το προφίλ, ο λογαριασμός, η αποστολή: ισχύει το πιο αυστηρό όριο" width="100%">
</details>

<details>
<summary><b>💾 Αντίγραφα ασφαλείας που μόνο εσείς ανοίγετε</b></summary>
<br>
<img src="../assets/el/backup.svg" alt="Η βάση δεδομένων κρυπτογραφείται κάθε μέρα και αντιγράφεται στους χώρους που επιλέγετε" width="100%">
</details>

## Πού βρίσκεται το έργο

<img src="../assets/el/status.svg" alt="Τι λειτουργεί και τι ακολουθεί" width="100%">

> [!NOTE]
> Το S3aled είναι νέο και το φτιάχνει ένα μόνο άτομο. Κρατήστε αλλού αντίγραφο των σημαντικών αρχείων, όπως με κάθε υπηρεσία.

## Τεκμηρίωση

Η τεκμηρίωση είναι διαθέσιμη στα αγγλικά και στα γαλλικά.

| Γνωριμία | Λειτουργία | Συμμετοχή |
| --- | --- | --- |
| [Αποστολή και παραλαβή](../en/using.md) | [Εγκατάσταση](../en/install.md) | [Συνεισφορά](../../CONTRIBUTING.md) |
| [Πώς λειτουργεί](../en/how-it-works.md) | [Αποθήκευση](../en/storage.md) · [E-mail](../en/email.md) | [Ανάπτυξη](../en/develop.md) |
| [Ασφάλεια](../en/security.md) | [Λογαριασμοί](../en/accounts.md) · [Διαχείριση](../en/admin.md) | [Αναφορά κενού ασφαλείας](../../SECURITY.md) |
| [Ερωτήσεις](../en/faq.md) | [Ενημέρωση και αντίγραφα ασφαλείας](../en/maintain.md) | [Ιστορικό αλλαγών](../../CHANGELOG.md) |

## Άδεια

Ο κώδικας είναι δημόσιος (*διαθέσιμος πηγαίος κώδικας*), με την άδεια [PolyForm Noncommercial 1.0.0](../../LICENSE.md) και [πρόσθετες άδειες](../../LICENSE-EXCEPTIONS.md). Ισχύουν αυτά τα δύο αρχεία, που είναι στα αγγλικά· η εικόνα απλώς τα συνοψίζει.

<img src="../assets/el/licence.svg" alt="Δωρεάν για προσωπική χρήση, συλλόγους, σχολεία, δημόσιες υπηρεσίες, και για εταιρείες, για τις ομάδες τους και την ανταλλαγή αρχείων με πελάτες. Η πώληση του S3aled ή μιας υπηρεσίας που βασίζεται σε αυτό χρειάζεται γραπτή συμφωνία." width="100%">

Για να ζητήσετε συμφωνία ή υπηρεσία: [Bastian-Noel στο GitHub](https://github.com/Bastian-Noel).
