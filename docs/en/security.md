# Security

To report a flaw, follow [SECURITY.md](../../SECURITY.md), never a public issue.

## Who can read a file

| | Not encrypted | Encrypted |
| --- | --- | --- |
| Someone with the full link | Yes, with the password if there is one | Yes, with the password if there is one |
| Whoever runs the server | **Yes** | No |
| The storage provider | **Yes** | No |
| Someone who steals a backup | No: it holds no file, and is encrypted | No |

The names and sizes of files are known to the server in every case.

## Encryption

- AES-256-GCM, with a new key for each file and a new vector for each part.
- For the owner, that key is wrapped with RSA-OAEP 3072.
- For the link, it is wrapped with a secret placed after the `#`.
- The owner's private key is itself encrypted by a key made from the password, by PBKDF2 with 600,000 rounds.

All of it happens in the browser, with its own cryptography (Web Crypto).

## Access

- Sessions in cookies that scripts cannot read, with a limit in time and in devices.
- A check against forged requests on every change.
- Links and codes are random, and only their fingerprint is stored.
- Repeated attempts are slowed down.
- The first account needs a code shown on the server only.
- The last super administrator cannot be removed.

## Limits to know

- **The server gives the page.** Someone who takes control of it could change the code sent to browsers. Encryption protects from a curious host or a stolen disk, not from that.
- **A lost password** cannot be recovered for encrypted files. The recovery key is there for this.
- **Encryption is not a virus scan.** Nothing checks the content of files.
- **An expired link** cannot take back what was already downloaded.
- **No outside audit** has been made yet.

## For your installation

- [ ] The site is in `https://`
- [ ] The port of S3aled is not open to the internet, only your proxy is
- [ ] The bucket is private, and used by S3aled alone
- [ ] Two-step sign-in is on for administrators
- [ ] Backups are on, and the key is kept elsewhere
- [ ] A copy of `secrets.json` and `.env` is in a safe place
- [ ] You follow new versions

With several servers, add a limit on requests at the proxy: the built-in one counts per server.

---

[Documentation](README.md) · **Next:** [Questions](faq.md)
