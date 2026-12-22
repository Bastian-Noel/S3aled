# E-mail

S3aled works without e-mail: links are copied, or shown as a QR code. With it, you can also send a link, receive alerts, invite people and let them reset their password.

## Set it up

**Administration, Service, E-mails**: choose your provider, or « other », then paste what it gives you.

| To fill in | Example |
| --- | --- |
| Server and port | `smtp.example.com`, `587` |
| User and password | those of **SMTP**, often different from your account's |
| Sender | `files@example.com`, an address your provider allows |

Then send yourself a test. The page says what the server answered.

The same can be written in `.env`; the page then shows it locked:

```ini
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=…
SMTP_PASS=…
SMTP_FROM=files@example.com
```

> [!TIP]
> In a Docker `compose` file, `$$` stands for a single `$`. If you copy a password from there, write only one.

## Stay out of the junk folder

Add to your domain the lines your provider gives you:

- **SPF** and **DKIM** prove that the mail comes from you.
- **DMARC**, name `_dmarc`, type TXT, for example `v=DMARC1; p=none; rua=mailto:you@example.com`.

## The messages

Every message can be rewritten, with a preview. One you have not touched is sent in the language of its reader. One you rewrote goes out as you wrote it.

## Send a link by e-mail

Before sending files, **Recipient** adds a message, sends the link and can ask for a receipt when the files are downloaded. Limits: 20 addresses for a link, 100 e-mails a day for an account.

For an encrypted transfer the e-mail does not hold the key, which the server does not have. Copy the full link and give it yourself.

---

[Documentation](README.md) · **Next:** [Accounts](accounts.md) · [Administration](admin.md)
