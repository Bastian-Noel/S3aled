# API

[For developers](README.md) · [Rules the code must keep](invariants.md)

Every authenticated mutation requires the session cookie and an `x-csrf-token` header. Public mutations use the opaque token from the URL and, depending on the flow, an `x-upload-token`, `x-submission-token`, or `x-claim-token` header.

## Public configuration and authentication

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/health` | Report API health and whether object storage is configured. |
| GET | `/v2/public/config` | Return branding and public capabilities without secrets. |
| POST | `/v2/auth/bootstrap` | Create the first superadmin once, with the `installCode` shown in the server console. |
| POST | `/v2/admin/setup/complete` | Superadmin: end the installation assistant. Until then `GET /v2/admin/settings` answers `setupPending: true` and the orphan cleanup does not run. |
| PUT | `/v2/admin/settings/default-automations` | Superadmin: the common automation rules, followed by every profile. Refuses actions that move money. |
| GET | `/v2/admin/account-types/:id/automations` | Superadmin: latest runs and current failures of each rule. `GLOBAL` as id means the common rules, here and in the two routes below. |
| POST | `/v2/admin/account-types/:id/automations/simulate` | Superadmin: what a rule, saved or not, would do now. Writes nothing. |
| POST | `/v2/admin/account-types/:id/automations/:ruleId/retry` | Superadmin: let a stopped rule run again. |
| GET, PUT | `/v2/admin/backups` | Superadmin: state of the encrypted backups; settings and public key. |
| POST | `/v2/admin/backups/run` | Superadmin: back up now. |
| POST | `/v2/auth/login`, `/logout` | Open or close a session. |
| GET | `/v2/auth/me` | Return the account, effective limits, credits, and current session. |
| POST | `/v2/auth/csrf` | Issue a fresh CSRF token after a page reload. |
| POST | `/v2/auth/change-password` | Rotate the password and re-encrypted owner vault atomically. |
| POST | `/v2/auth/password-reset/request`, `/consume` | Optional SMTP reset flow with anti-enumeration behavior. |

## Profile, credits, and sessions

| Method | Route | Purpose |
| --- | --- | --- |
| PUT | `/v2/me/profile` | Update display name and optional email address. |
| PUT | `/v2/me/preferences` | Update preferences within the effective customization policy. |
| GET/PUT | `/v2/me/key-vault` | Read or store an owner private-key vault already encrypted by the browser. |
| GET/DELETE | `/v2/me/sessions[/:id]` | List or revoke the account's sessions. |
| GET | `/v2/me/interface-config` | Return effective presentation, capabilities, denial reasons, constraints, and usage. |
| POST | `/v2/costs/estimate` | Create a server-validated cost estimate. |
| GET | `/v2/credits/status`, `/ledger` | Return balance, reserved and available amounts, and ledger history. |
| GET/POST/DELETE | `/v2/me/limit-requests[/:id]` | List, create, or cancel limit increase requests. |

## Files and direct multipart uploads

| Method | Route | Purpose |
| --- | --- | --- |
| POST | `/v2/uploads` | Reserve quota and credits, then return a signed PUT or multipart plan. |
| GET/DELETE | `/v2/uploads/:id` | Resume, inspect, or abort an upload. |
| POST | `/v2/uploads/:id/parts` | Sign a bounded batch of multipart parts. |
| PUT | `/v2/uploads/:id/parts/:partNumber` | Confirm an ETag and uploaded size. |
| POST | `/v2/uploads/:id/heartbeat` | Keep a long-running client operation alive. |
| POST | `/v2/uploads/:id/complete` | Complete multipart, perform S3 HEAD checks, validate the manifest, and finalize. |
| GET/DELETE | `/v2/files[/:id]` | List owned files or delete one with the applicable refund. |
| GET | `/v2/files/:id/download-url` | Short-lived signed URL (saved under the file's name) for a file the owner received through a file request. Files sent by a guest answer 404: they belong to the guest. For an encrypted file, `file` also carries its integrity and `crypto` manifest with `ownerWrappedCek`, the file key wrapped for the owner: the browser unwraps it and decrypts. `FILE_ENCRYPTED` when that key is missing. |

The signed address returned to the browser points to S3 or R2, or, for a storage on the server's disk, to the API itself.

## Transfers, file requests, and guest passes

| Domain | Private routes | Public routes |
| --- | --- | --- |
| Transfer | `/v2/transfers`, `/:id`, `/:id/rotate-token` | `/v2/public/transfers/:token`, `/downloads` (`delivery: "native"` for one unencrypted file: attachment URL valid for the session, completed by maintenance at expiry), `PATCH /downloads/:id` (progress), `/downloads/:id/urls` (re-sign within the counted session for Range resume), `/downloads/:id/complete`, `/downloads/:id/fail` (with the real `offsetBytes`). |
| File request | `/v2/file-requests`, `/:id`, token rotation, submission listing. The list gives `receivedFileCount` and `receivedBytes` | `/v2/public/file-requests/:token` (with the owner's `ownerPublicKeySpki`), submission creation and completion, `DELETE /submissions/:id` (header `x-submission-token`, gives the place of an unfinished deposit back and discards its files). |
| Guest pass | `/v2/guest-passes`, `/:id` | `/v2/public/guest-passes/:token`, `POST /claim`, `DELETE /claim` (header `x-claim-token`, gives the link back and discards the unfinished files), `/complete`. |

A file request accepts `followLimits` (`SIZE`, `FILES`) and `requiredIntegrityMode`, with the same meaning as for a guest pass. Its public limits are also capped by the owner's current limits, and `SIZE` by the room left on their space.

A guest pass lends sending capacity to someone without an account. `maxSends` sets how many sends it allows, `followLimits` (`SIZE`, `FILES`, `EXPIRY`, `DOWNLOADS`) lists the limits that stay equal to the owner's (`followOwnerLimits`, kept for former links, means `SIZE` and `FILES`), `requiredIntegrityMode` imposes the file check (`INTEGRITY_MODE_REQUIRED` otherwise; `null` leaves the choice to the guest), and `allowGuestExpiry`, `allowGuestDownloads` and `allowGuestMessage` say what the guest may choose. The limits returned by the public route are always capped by the owner's current limits. `/complete` accepts `expiryDays` and `maxDownloads`; a value beyond the pass answers `GUEST_CHOICE_FORBIDDEN`. In `/v2/transfers`, a guest's share has no files, message, link or keys, only `guestSizeBytes`, rounded up.

### Links reserved to e-mail addresses

Creating a file request or a guest pass accepts `recipientEmails`, `restrictToRecipients` and `emailRecipients`. Both options need an active mail service and `sharingPolicy.allowEmailVerification` / `allowLinkEmails` (global and profile); an account sends at most 100 link e-mails a day.

While a link is reserved, its public route answers `{ locked: true }` without its title or limits. The visitor calls `POST /v2/public/{file-requests|guest-passes}/:token/access-code` with an address (same answer whether it is listed or not; 5 codes an hour, valid 10 minutes), then `POST …/access` with the code (5 tries). The token returned lasts 24 hours and goes in the `x-link-access` header.

`GET /v2/admin/audit` returns readable labels, a category and `facets` for the filters. Titles given by other accounts are never included. `GET /v2/credits/ledger` returns exact amounts, not rounded to the cent.

## Shares by e-mail

`POST /v2/transfers/:id/email` sends a share to up to 20 addresses, `PUT /v2/transfers/:id/receipt` turns the download receipt on or off. A guest does the same on the share they just made through `/v2/public/transfers/:id/{email,receipt}`. The link comes without its key when the files are encrypted: the server never has it.

## Sign-in, domains and OIDC

| Route | Purpose |
| --- | --- |
| `POST /v2/auth/sign-in-options` | How an address signs in: password, company sign-in, or company sign-in only. |
| `GET /v2/auth/oidc/:id/start`, `GET /v2/auth/oidc/callback`, `POST /v2/auth/oidc/link` | Company sign-in (code flow with PKCE), and linking it once to an existing account with its password. |
| `POST /v2/auth/signup/request`, `POST /v2/auth/signup/complete` | New account with a code sent by e-mail. |
| `/v2/me/two-factor`, `/confirm`, `/disable` | Authenticator application and backup codes. |
| `/v2/me/key-recovery` | Recovery key of the encryption vault, already wrapped by the browser. |
| `/v2/admin/domains`, `/:id`, `/:id/verify`, `/test` | Domain rules, DNS proof, and what happens to an address. |
| `POST /v2/admin/signups/:id/:decision` | Accept or refuse a waiting account. |
| `/v2/admin/oidc`, `/:id`, `/:id/check`, `PUT /v2/admin/rescue-account` | Connectors, their check, and the account that keeps its password when OIDC is required. |

## Storages

`/v2/admin/storages[/:id]` lists, creates, edits and removes storages (`S3` or `LOCAL`); `/:id/test` tries one. The last one cannot be removed. `PUT /v2/admin/storage-routing` saves the order, weights, capacities and rules; `POST …/test` says where a file would go.

## Legal pages, reports and personal data

| Route | Purpose |
| --- | --- |
| `GET /v2/public/legal` | Published texts and contact. `/v2/public/config` says which pages exist. |
| `POST /v2/public/reports` | Report a link by kind and token. The browser drops the key; the token is kept sealed until a decision, only if the visitor agrees. |
| `POST /v2/public/privacy/code`, `POST /v2/public/privacy/requests` | A person without an account proves their address, then sees or claims what is kept about it. |
| `GET /v2/me/data-export`, `/v2/me/privacy-requests[/:id]` | Copy of an account's data, and request to delete the account. |
| `GET/PUT /v2/admin/legal` | Texts, contact, links shown to visitors, `country`, `regions` and `answerDays`. A missing one of the last three keeps its value. |
| `GET /v2/admin/legal/facts` | Current values cited as `{{…}}` in the texts, every storage, and what each downloaded document said. |
| `POST /v2/admin/legal/documents` | Remembers the values a document (`register`, `processors`, `contract`, `breach`) was downloaded with. |
| `/v2/admin/reports`, `/:id/decision` | `BLOCK`, `UNBLOCK`, `DISMISS`, `DELETE_FILES`. A blocked link answers `410 LINK_BLOCKED`. |
| `/v2/admin/privacy-requests`, `/:id/decision` | `ACCEPT`, `REFUSE` (with a reply), `DONE`. |

## Administration

Delegated `ADMIN` accounts can only use explicitly granted dashboard, audit, notification, notification-processing, and maintenance surfaces. `SUPERADMIN` accounts manage users, account types, credit adjustments and cycles, limit requests, and all application settings.

Settings are updated under `PUT /v2/admin/settings/*` using these sections:

- `branding`
- `pwa`
- `interface`
- `features`
- `upload-policy`
- `sharing-policy`
- `default-limits`
- `global-limit-ceilings`
- `default-financial-profile`
- `customization`
- `credits`
- `credit-automation`
- `security`
- `retention`
- `smtp`
- `operations`

| Route | Purpose |
| --- | --- |
| `GET /v2/admin/attention` | What waits for an answer, per page: the red dots. |
| `GET /v2/admin/alerts`, `POST /read`, `/close`, `/test`, `/check`, `PUT /settings` | Alerts, who receives them, and when. |
| `GET /v2/admin/tracking` | The service right now, on the statistics page. |
| `GET /v2/admin/statistics?days=7\|30\|90\|365&offset=` | Figures over a period, on the reader's own days. No file name. |
| `GET /v2/admin/environment`, `PUT /own` | Settings written on the server, and whether an own value replaces them. |
| `POST /v2/admin/config/export`, `/preview`, `/import` | Configuration as YAML. Secrets only with a password, encrypted. |

Dashboard, audit, notifications, and maintenance use independent delegated permissions. Every other `/v2/admin/*` route remains superadmin-only.
