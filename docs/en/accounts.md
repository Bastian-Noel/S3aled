# Accounts

**Administration, People** gathers accounts, their profiles and how they sign in.

## Roles and profiles

| | Decides |
| --- | --- |
| **Role** | What a person may manage: *user*, *administrator* with chosen rights, *super administrator* with all |
| **Profile** | What a person may do: sizes, room, lifetime of links, functions, price |

Give people a profile rather than separate settings: changing the profile then changes everyone.

Limits go from the service to the profile, then to the account. A profile never exceeds the service.

## Create accounts

- **One by one**: **New account**. The first password is replaced at the first sign-in.
- **By e-mail domain**: anyone with an address in `@example.com` creates their own account.
- **By company sign-in**: an account appears the first time someone signs in.

### By domain

1. **Accounts, Domains**, add `example.com`.
2. Copy the TXT line to where you manage the domain, then **Verify**. Without this proof, every account waits for your approval.
3. Choose: created at once, on approval, by invitation, or refused. And the profile given.
4. Try an address in the tester: it tells which rule applies.

### Company sign-in (OpenID Connect)

Microsoft Entra, Google, Okta, Keycloak and others.

1. **Accounts, OIDC sign-in**, add a connector.
2. At your provider, create a *web* application with the return address shown. Paste its identifier and its secret.
3. **Test**, then choose the connector in the domain.

An existing account is linked once, with its password. An exception can give another profile to a group.

> [!IMPORTANT]
> Before making it compulsory, choose an **emergency account**. It keeps its password, and lets you in if your provider fails.

## Two-step sign-in

Each person turns it on in **Settings, Password**, with an application such as Aegis or Google Authenticator. An administrator can remove it if the telephone is lost.

## Passwords and encrypted files

The password also opens the encrypted files, in the browser. The server cannot do it instead.

- **Password known, and changed**: nothing is lost.
- **Password forgotten**: the account opens again, but encrypted files need the old password or the **recovery key**.

Ask people to keep their recovery key somewhere safe.

---

[Documentation](README.md) · **Next:** [Administration](admin.md) · [Use](using.md)
