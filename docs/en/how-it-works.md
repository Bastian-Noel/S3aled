# How it works

![From the sender to the recipient](../assets/en/flow.svg)

The **browser** does the heavy work: compress, encrypt, cut into parts, check. The **server** knows who may do what. The **storage** keeps the files.

```mermaid
flowchart LR
  B["Browser"] -- "may I?" --> A["S3aled server"]
  A -- "signed address" --> B
  B == "the file, in parts" ==> S[("S3 / R2")]
  A --- D[("SQLite or PostgreSQL")]
```

With S3 or R2, files never cross your server: a small machine is enough. With the server's own disk, they go through it.

## Sending

1. The browser prepares the files. A folder keeps its structure.
2. The server checks rights and limits, and reserves the room.
3. It returns addresses valid for a short time, one for each part.
4. The browser sends several parts at once, more or fewer according to the connection.
5. The server checks the size and the parts, then creates the link.

## When something breaks

![A cut is not a failure](../assets/en/resume.svg)

| Event | Sending | Downloading |
| --- | --- | --- |
| Connection lost | Waits, then sends the missing part | Continues from the exact byte |
| No byte for a while | Starts the part again | Continues |
| Address expired | Asks for another | The same, without counting a second download |
| Page reloaded | Resumes when the same file is chosen, if not encrypted | Starts again |

## Encryption

![The key never reaches the server](../assets/en/encryption.svg)

Each file has its own key, made in the browser. The link carries what opens it after the `#`, a part browsers never send to a server. Details and limits: [Security](security.md).

## Downloading

The page picks the best way for the browser and the file:

| Case | Way |
| --- | --- |
| Chrome or Edge, on a computer | Written straight to the chosen file |
| Large file, not encrypted | Given to the browser's download manager |
| Large encrypted file | Decrypted as it arrives |
| Large encrypted file on Safari or iOS | Kept in memory first, with a warning |
| Everything in a ZIP | Built in memory: for large volumes, take files one by one |

## Around

- **Database**: SQLite in one file, or PostgreSQL for several servers.
- **Regular work**, done by the server itself: expiry, cleanup, alerts, backups, automations.
- **No tracking**: S3aled sends no usage data to its author.

---

[Documentation](README.md) · **Next:** [Security](security.md) · [Develop](develop.md)
