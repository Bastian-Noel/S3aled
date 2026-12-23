# Changelog

Versions read `major.minor.patch`. A major version asks something of you. While the number starts with `0`, a minor one may too: it is then written under « To do ».

## 0.2.0 (23 December 2026)

### To do

Coming from 0.1.0, which had two images:

- The site and its server are now one image and one address. Replace the old compose file with [`compose.yml`](compose.yml), and `APP_ORIGIN` and `API_ORIGIN` with `PUBLIC_URL`.
- The program no longer runs as administrator. For a volume created before: `docker run --rm -v <volume>:/data alpine chown -R 1000:1000 /data`.

### Added

- **Installing:** one command for Docker on Windows, macOS and Linux, with a domain, a tunnel or your own proxy. Linux service without Docker. Portable version for Windows.
- **14 languages**, with variants for Canada, the United Kingdom, Latin America and Portugal. E-mails go out in the language of their reader.
- **Storage:** several at once, S3 or the server's disk, with rules, capacities and an automatic next one when full.
- **Accounts:** e-mail domains, company sign-in (OpenID Connect), two-step sign-in, recovery key.
- **Sharing:** link by e-mail with a receipt, encrypted file requests, resuming of uploads and downloads.
- **Administration:** alerts, statistics, automations, configuration in YAML, settings in `.env`.
- **Backups:** encrypted, each day, copied to the storages you choose.
- **Legal pages:** filled by simple questions, for your country and those of your users. Reported links, requests about personal data.

### Changed

- Administration in three levels: groups, pages, tabs.
- A deleted account loses its name, address and keys. Only its accounting entries remain.
- The licence: PolyForm Noncommercial, with permissions for companies and public services.

### Fixed

- Transfers started together all went to the same storage, and could exceed its limit.
- A transfer in progress counted twice in the room used.
- An update could stay invisible for 30 days because of the cache.

## 0.1.0 (6 August 2026)

First version: direct uploads to S3 or R2, shares, file requests, guest links, credits.
