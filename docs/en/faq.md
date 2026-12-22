# Questions

## Before installing

**Is it free?** Yes, for yourself, an association, a school, a public service, and a company for its teams and its exchanges with clients. Selling it or a service based on it needs an agreement. See the [licence](../../LICENSE-EXCEPTIONS.md).

**Is it open source?** The code is public and you may change it, but some commercial uses need an agreement. The right word is *source-available*.

**Does the recipient need an account?** No. Nor does someone who sends you files through a request.

**How large can a file be?** The default ceiling is 500 GiB. In practice, your storage decides.

**Does my computer have to stay on?** The machine that runs S3aled does. For a service open all the time, take a small server or a NAS.

**Which machine?** With S3 or R2, a very small one, since files do not cross it. With its own disk, plan the room for the files.

**Which languages?** English, French, Spanish, Portuguese, German, Italian, Dutch, Russian, Greek, Hindi, Bengali, Indonesian, Simplified Chinese and Japanese. English, French and Spanish were checked on screen; the others were translated from them, and [corrections are welcome](../../CONTRIBUTING.md).

## Something does not work

**I lost the installation code.** Restart S3aled: a new one is in the [log](install.md#find-the-installation-code).

**I lost the administrator's password.** Another super administrator can give a new one, and so can the « forgotten password » link if e-mail is set up. There is no other way in: name two super administrators.

**Sending fails at once.** With S3 or R2, it is nearly always the [CORS rule](storage.md#allow-the-site-cors): the address must be exactly yours. Otherwise compare `PUBLIC_URL` with the address in the browser.

**Sending stops around 100 MB.** A proxy limits requests. With nginx: `client_max_body_size 0`. Cloudflare has its own limit: use R2.

**« Encryption is not available ».** The site is not in `https://`. Browsers allow encryption only there, and on `localhost`.

**The link opens, but the file cannot be read.** The end of the link, after the `#`, was cut when copied. Send it again in full.

**E-mails do not arrive.** Send a test in **E-mails** and read the answer. Then check SPF, DKIM and the junk folder.

**A setting is locked.** It comes from `.env`. **Set my own value** replaces it.

**The page still shows the old version.** Reload it once.

## Get help

Look at the log, then [open an issue](https://github.com/Bastian-Noel/S3aled/issues) with your version, your kind of installation and the message. Never post a password, a key or a full link.

---

[Documentation](README.md)
