# All settings

**148 settings**, written from the application's own catalogue: nothing is added by hand. On top of them come the rules you build: [automations](automations.md), [distribution](storage.md#several-storages), [domains and company sign-in](accounts.md).

In the application, `Ctrl K` opens a setting directly by its name.

## People, Account profiles, Limits

| Setting | What it is for |
| --- | --- |
| **Total storage space** | Disk space allocated to this profile’s active files. |
| **Maximum file size** | Maximum size allowed for a single uploaded file. |
| **Maximum transfer size** | Total combined size of the files in a single transfer. |
| **Files per transfer** | Maximum number of files in a single transfer. |
| **Simultaneous uploads** | Maximum number of uploads an account with this profile can run at the same time. |
| **Active share links** | Maximum number of share links active at the same time. |
| **Maximum link duration** | Maximum number of days before a share link expires automatically. |
| **Downloads per link** | Maximum number of downloads allowed per link. Leave blank for unlimited, if unlimited downloads are allowed. |

## People, Account profiles, Upload

| Setting | What it is for |
| --- | --- |
| **File filtering mode** | How files uploaded through the app are filtered. |
| **Allowed extensions** | Extensions accepted when filtering is set to “Allow only the list”. |
| **Blocked extensions** | Extensions refused when filtering is set to “Block only the list”. |
| **Allowed MIME types** | MIME types accepted when filtering is set to “Allow only the list”. |
| **Blocked MIME types** | MIME types refused when filtering is set to “Block only the list”. |
| **Relative paths (folder structure)** | Lets users keep their folder structure when uploading. |
| **Local encryption policy** | Client-side encryption policy (AES-256-GCM), applied before files are sent. |
| **Integrity policy** | How the integrity of uploaded data is verified. |
| **Required integrity algorithm** | Integrity algorithm to use when the policy requires an integrity check. |
| **Force ZIP** | Requires all files in a transfer to be bundled automatically into a single ZIP archive. |
| **Max files in a ZIP** | Maximum number of files that can go into a single ZIP archive. |
| **Unlimited downloads** | Allows share links with no download limit. |
| **Max file name length** | Maximum length of a file name (in characters). |
| **Max folder depth** | Maximum depth of subfolders when a folder structure is dropped in. |
| **Send without checking files** | Allows file verification to be turned off when sending. |

## People, Account profiles, Share

| Setting | What it is for |
| --- | --- |
| **Limit increase request** | Lets accounts with this profile request limit increases. |
| **Share token rotation** | Allows the token of an existing share link to be rotated. |
| **Download session length** | How long a public download session token stays valid (in minutes). |
| **Restrict a link to email addresses** | Lets a file request or guest link be restricted to chosen addresses. |
| **Send a link by email** | Lets the app itself send shares, file requests and guest links to their recipients, along with delivery receipts. |
| **File requests** | Allows links where others can drop off files without an account. |
| **Requests open at the same time** | Number of active file requests per account. |
| **Guest links** | Allows an account to let someone without one send files. |
| **Guest links open at the same time** | Number of active guest links per account. |
| **Link style** | How the custom part of new links is written (shares, requests, guest links). |

## People, Account profiles, Credits and quotas

| Setting | What it is for |
| --- | --- |
| **Funding mode** | Sets the billing mode for this profile’s operations (upload, storage, download). |
| **Monthly spending limit** | Monthly credit spending cap for this profile. Leave blank for no monthly limit. |
| **Maximum simultaneous reservation** | Maximum amount of credits reserved at the same time for operations in progress. |
| **Limit increase requests** | Allows quota increase requests from the interface. |
| **Usage alerts** | Turns on email alerts for credit usage. |
| **Alert thresholds (%)** | Usage percentages that trigger an alert. |

## People, Account profiles, Interface

| Setting | What it is for |
| --- | --- |
| **Navigation order** | Order and visibility of the main menu items for this profile. |
| **Drag and drop** | Allows files to be added by drag and drop. |
| **Paste from clipboard** | Allows files to be pasted (Ctrl+V). |

## People, Account profiles, Account and notifications

| Setting | What it is for |
| --- | --- |
| **Password management** | Allows password changes from the personal account area and password resets by email for this profile. |
| **Notification preferences** | Lets users manage their email alerts. |
| **Time zone changes** | Allows the display time zone to be customized. |
| **Allowed themes** | Visual themes allowed for this profile. |

## People, Sign-in and passwords

| Setting | What it is for |
| --- | --- |
| **Maximum session length** | Maximum lifetime of a signed-in user’s session (in hours). |
| **Maximum inactivity** | Period of inactivity after which a session is closed automatically (in minutes). |
| **Sessions per user** | Maximum number of sessions a single user account can have active at the same time. |
| **Forbid the username in the password** | Refuses passwords that contain the user’s username or name. |
| **Password change required at first sign-in** | Requires every new account to choose its own password. |
| **Password change required after a reset** | Requires users to replace a password that was reset by an administrator. |
| **Sign-in attempt window** | Period, in minutes, over which failed sign-in attempts are counted. |
| **Maximum password length** | Maximum number of characters in a standard password. |
| **Maximum sign-in attempts** | Number of failures allowed before a temporary lockout. |
| **Minimum password length** | Minimum number of characters in a standard password. |
| **Resets per hour** | Maximum number of password reset requests per hour. |
| **Reset link validity** | How long, in minutes, a reset link can be used. |
| **Password authentication mode** | Format required for passwords on the platform. |
| **Default words (passphrase)** | Number of words suggested by the passphrase generator. |
| **Passphrase dictionaries** | Word languages used by the generator. |
| **Maximum length (passphrase)** | Maximum number of characters in a generated passphrase. |
| **Maximum words (passphrase)** | Maximum number of words a user can ask for. |
| **Minimum length (passphrase)** | Minimum number of characters in a generated passphrase. |
| **Minimum words (passphrase)** | Minimum number of words in a generated passphrase. |
| **Word separator** | Character(s) placed between the words of a passphrase (1 to 4). |
| **Require a lowercase letter** | The password must contain at least one lowercase letter (a-z). |
| **Require a digit** | The password must contain at least one digit (0-9). |
| **Require a symbol** | The password must contain at least one special character (!@#…). |
| **Require an uppercase letter** | The password must contain at least one uppercase letter (A-Z). |
| **When the session limit is reached** | What happens when a user reaches their maximum number of sessions. |

## Storage, Cleanup

| Setting | What it is for |
| --- | --- |
| **Removal of share details** | Days after a share ends before file names and metadata are erased. |
| **History deletion** | Days after details are removed before all trace of the share is deleted. |
| **Received files after a request ends** | Days during which received files can still be downloaded once the request has expired. |
| **Ended receiving links** | Days during which an expired request, or a used, revoked, or expired guest link, stays in the list. |
| **Technical data** | Days to keep closed sessions, completed uploads, quotes, closed reservations, and sent emails. |
| **Orphan cleanup** | Deletes storage objects that no longer match any file. |
| **Cleanup frequency** | Time, in minutes, between two searches for orphaned objects. |

## Service, Pricing

| Setting | What it is for |
| --- | --- |
| **Display mode** | Choose how amounts appear in the application. |
| **Currency** | The currency in which all prices are entered and calculated. |
| **Write operations (per million)** | Cost of 1 million class A operations (PUT, multipart) at the S3 provider. |
| **Read operations (per million)** | Cost of 1 million class B operations (GET). |
| **Download volume discounts** | Discounts based on the expected number of downloads. |
| **Download per GiB** | Outbound cost of 1 GiB downloaded. |
| **Refund for early deletion** | Refunds the unused storage when a share is deleted before it expires. |
| **Refund rate** | Portion of the remaining storage that is refunded, in basis points (10,000 = 100%). |
| **Flat fee per transfer** | Amount added to each share, whatever its size. |
| **Minimum charge** | Lowest amount charged for a share. |
| **Minimum refund** | Below this amount, no refund is issued. |
| **Token value** | What one token is worth in the chosen currency. Example: €0.01 → 100 tokens for €1. |
| **Reserve for unlimited drop-off links** | Number of transfers reserved in advance for a drop-off link with no usage limit. |
| **Storage per GiB per month** | Cost of keeping 1 GiB for 30 days. |
| **Token name** | Display name of the credit unit (e.g. “credits”). |
| **Token symbol** | Short symbol shown after amounts (e.g. “cr”). |
| **Estimated downloads if unlimited** | Number of downloads assumed when estimating a link with no limit. |
| **Upload per GiB** | Inbound cost of 1 GiB uploaded. |

## Service, Emails

| Setting | What it is for |
| --- | --- |
| **Email sending** | Turns the email service on or off (password resets, notifications). |
| **Sender address** | Email address used as the sender of notifications. |
| **SMTP connection timeout** | Maximum time, in milliseconds, to wait for the SMTP server to respond. |
| **Sender name** | Name shown next to the sender address. |
| **SMTP server** | Address of the outgoing SMTP server (hostname or IP). |
| **Simultaneous SMTP connections** | Maximum number of connections open to the SMTP server at the same time. |
| **SMTP password** | Secret used to authenticate with the SMTP server. |
| **Reuse connections** | Keeps SMTP connections open to send several messages in a row. |
| **SMTP port** | Port of the outgoing mail server (587 STARTTLS, 465 TLS, 25 unencrypted). |
| **TLS from the start** | Opens an encrypted connection right away (port 465). |
| **SMTP username** | Username for SMTP authentication. |

## Service, Operations

| Setting | What it is for |
| --- | --- |
| **Guest pass usage time** | Time, in minutes, a guest has to drop off files after claiming their pass. |
| **Simultaneous downloads per link** | Number of downloads that can run at the same time on a single link. |
| **Upload session validity** | How long, in hours, an interrupted upload can be resumed. |
| **Audit log retention** | Number of days audit events are kept. |
| **Maintenance frequency** | Time, in minutes, between two automatic cleanup runs. |
| **Maintenance message** | Text shown to users during maintenance mode (500 characters max). |
| **Maintenance mode** | Blocks every user action that makes changes and shows the maintenance message. |
| **Notification batch size** | Number of notifications sent per processing run. |
| **Public actions per minute** | Number of actions per minute and per IP address on public links. |
| **Downloads started per minute** | Number of downloads a single IP address can start per minute. |
| **File transfers** | Allows files to be sent to the service. |
| **Share creation** | Allows a share link to be created after an upload. |
| **Download by link** | Allows shares to be opened and their files downloaded. |
| **File request creation** | Allows links to be created where others can drop off files. |
| **Drop-off to a request** | Lets visitors drop off files to a request that has already been sent. |
| **Guest link creation** | Lets someone without an account send files on a user’s behalf. |
| **Sending by guest link** | Lets guests use a link they have already been given. |

## Service, Installed app

| Setting | What it is for |
| --- | --- |
| **PWA support** | Turns on support for the progressive web app (PWA), installable on mobile devices and computers. |
| **Installed app name** | Full name shown during installation and in the launcher. |
| **Launch background color** | Color of the installed app’s splash screen. |
| **App description** | Text the browser shows when it offers to install the app. |
| **PWA display mode** | How the app looks when installed on a device. |
| **PWA icon source** | Where the icon shown on the home screen after installation comes from. |
| **App icon** | Address of the square icon used for installation. |
| **Offer installation** | Shows an “Install” button when the browser allows it. |
| **Offline interface** | Caches the interface so it can open without a network connection. |
| **PWA orientation** | Locks the screen orientation while the PWA is in use. |
| **Short name** | Name shown under the icon on the home screen. |
| **System bar color** | Color of the installed app’s status bar and title bar. |

## Public, Identity

| Setting | What it is for |
| --- | --- |
| **App name** | Public name of the application, shown in the header, emails, and platform metadata. |
| **Default theme** | Visual theme applied by default to new users and anonymous visitors. |
| **Logo** | Company logo image shown in the navigation bar and on public pages. |
| **Favicon** | Favicon shown in web browser tabs. |

## Settings (each person for themselves)

| Setting | What it is for |
| --- | --- |
| **Display name** | Name shown to the recipients of your shares. |
| **Email address** | Address used for notifications and password resets. |
| **Language** | Language of the interface and emails. |
| **Theme** | Appearance of the interface. |
| **Time zone** | Time zone used to display dates and deadlines. |
| **Notify me of drop-offs** | Emails you when someone drops off files in one of your requests. |
| **Notify me of downloads** | Emails you when a recipient downloads your files. |
| **Change password** | Replaces your current password. |

---

[Documentation](README.md) · **Next:** [Settings](settings.md) · [Automations](automations.md)
