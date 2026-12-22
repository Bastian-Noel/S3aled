# Rules the code must keep

A change that breaks one of these is a bug, even if every test passes.

## Files

- With S3, no file byte crosses the server: the browser uses signed addresses that expire. With the server's disk, the same protocol is served by the API itself, with addresses signed in the same way.
- Storage keys never leave the server.
- Compressing, hashing, encrypting and decrypting happen in the browser, by streams wherever the browser allows it.
- A name received from a user is never used as a path on the disk.

## Accounts and tokens

- Session cookies are opaque, `HttpOnly`, `SameSite=Strict`, and `Secure` in production. Every change by a signed-in user carries a CSRF token. The only `Lax` cookie is the short one of a company sign-in.
- Each kind of link has its own random token. Only a fingerprint is stored.
- What follows the `#` of a link never reaches the server, and is never written in a log.
- The first super administrator needs the code printed in the console. It changes at each start and works once.
- The last active super administrator cannot be removed, disabled or demoted.
- A disabled or expired account can neither open nor continue a session.
- `TRUST_PROXY=true` only when the server cannot be reached except through the proxy.

## Rights and limits

- The server decides. What the interface hides is also refused by the API.
- A profile never exceeds the service, an account never exceeds its profile without an explicit exception, a guest link never exceeds its owner's present limits.
- What a guest sends stays private from the owner of the link: no names, exact size, number of files, message or link.
- Two locks for the same room: quotas and credits are read again under a lock (`BEGIN IMMEDIATE` in SQLite, `FOR UPDATE` in PostgreSQL) before being reserved.

## Downloads

- A signed address is given only within a counted download. Resuming asks for another in the same one, at most 8 times.
- A download is counted when its address is given, not when the browser says it is finished.
- `delivery: "native"` is for one unencrypted file. Its address lives as long as the download session, since the browser resumes with it. The object is deleted only after that session.

## Money

- Amounts are whole micro-units, never decimals.
- Each ledger entry has a key that prevents it from being written twice. The ledger is never purged.
- Rules common to all profiles cannot move money.

## Encryption

- One random AES-256-GCM key per file, one random 96-bit vector per part, never used twice.
- The owner's private key is sent to the server only after the browser encrypted it.
- Resetting a password keeps the vault: the old password still opens it.
- The server checks the shape of the manifest, not the content: it cannot read it.
- Known limit: a compromised server could hand out another public key, or another page.

## Cleanup and backups

- The search for orphan files never runs before the first account exists and the installation assistant is finished. A new database knows no file: it would empty a bucket already in use.
- A backup is encrypted with a public key. The private one is created in the administrator's browser and never sent.

## Words

- Every text shown to someone goes through `t()` or `tn()`. A text stored for later goes through `later()` and is translated for its reader.
- A legal text that is written or published never changes by itself. The new version is proposed, with its differences.

## Several servers

PostgreSQL keeps the locks valid between them. The limit on requests is counted per server: put another one in front.
