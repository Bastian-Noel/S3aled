# Administration

Open `/admin`. Pages are in five groups, and `Ctrl K` finds any setting by its name.

| Group | What is there |
| --- | --- |
| **Monitoring** | Overview, statistics, alerts, limit requests, reports, activity log |
| **People** | Accounts, profiles, sign-in and passwords |
| **Storage** | Storages, distribution, limits, cleanup |
| **Service** | Pricing, e-mails, operations, installed app |
| **Public** | Identity, legal pages, personal data |

## Give the site your face

**Public, Identity**: name, logo, colours, first page. Each person can choose a language, and a theme among those you allow. A visitor gets the language of their browser, and English if it is not available.

## Watch

- **Overview** tells what needs you today.
- **Statistics** shows activity, files, shares and accounts over a period. Exports to CSV.
- **Alerts** warn you on screen and by e-mail.

| Family | Alerts |
| --- | --- |
| Requests to handle | Limit, account, reported link, personal data |
| Accounts | Created, deleted, about to expire, nearly full |
| Security | New administrator, too many sign-in attempts, two-step sign-in turned off, setting changed by someone else |
| Storage and transfers | Nearly full, full, out of reach, failed transfers, very large file |
| Service | Backup, e-mails, company sign-in, automation, maintenance mode |

A problem closes when it is solved, a request when you answer. By default, only requests and important alerts are also sent by e-mail.

## Set limits

![Each limit inside the one before](../assets/en/limits.svg)

Four places, from the widest to the narrowest: the service, the profile, the account, the transfer. The most specific one wins, and nothing exceeds the service.

People can ask for more, if their profile allows it. You answer in **Limit requests**.

## Count costs (optional)

Leave it off for a free service. Otherwise **Service, Pricing** counts what each transfer costs you: sending, storage over time, downloads. A profile then says what people see and how they are funded: nothing, a monthly budget, or credits you give.

> [!NOTE]
> These are estimates for your own management. S3aled takes no payment, and does not replace your provider's invoice.

## Automations

« When a storage is 80% full, warn. » A rule has conditions and actions, common to all or for one profile. You can try it before turning it on, without changing anything.

## Maintenance mode

**Operations** closes the site to everyone but administrators, with your message. Transfers under way resume afterwards.

---

[Documentation](README.md) · **Next:** [Update and back up](maintain.md) · [Legal pages](legal.md)
