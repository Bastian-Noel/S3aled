# Automations

<img src="../assets/en/settings-automations.svg" alt="When storage used reaches 80%, an alert goes to the account" width="100%">

**People, Account profiles, Automations.** A rule says: **when** this happens, **then** do that, for each account of the profile.

Start from a ready-made model: monthly balance, low balance top-up, quota alert, welcome email, too many active links. Or from a blank rule.

## When

Several conditions combine with **and** or **or**.

| Type | Choices | The rule acts |
| --- | --- | --- |
| **Schedule** | Every day, week, month, quarter, six months, year | Once per period |
| **Event** | Account created, upload complete, share created, revoked or expired, download complete, credits adjusted, password changed | Each time, at the next maintenance pass |
| **Threshold** | Balance, reserved amount, storage used, share of the quota, uploads in progress, active links | When the threshold is crossed, then waits until it is crossed back |

## Then

Actions run in order.

| Action | Effect |
| --- | --- |
| **Add to wallet** | Adds a fixed or calculated amount |
| **Set the balance to…** | Sets the balance, without touching what is reserved |
| **Send an alert** | Warns the account |
| **Send an email** | Sends your message. It needs an [e-mail service](email.md) and an address on the account |

## Write a message

These words fill in by themselves:

`{{user.name}}` `{{user.username}}` `{{user.email}}` `{{wallet.balance}}` `{{wallet.available}}` `{{period.customer_charge}}` `{{storage.used_gib}}` `{{storage.percent}}`

## Calculate an amount

Operators `+ − × ÷ %` and parentheses, functions `min` `max` `round` `floor` `ceil` `abs`, and these values:

`wallet.balance` `wallet.available` `wallet.held` `period.customer_charge` `budget.limit` `budget.remaining` `storage.used_gib` `storage.percent`

Example, 10% of the balance, 10 at most, plus 10:

```text
min(wallet.balance * 10%, 10) + 10
```

## Try, then follow

- **Simulate** shows the accounts affected now. Nothing is run.
- **Latest runs** shows what was done.
- A failure is tried again. After five, the rule stops for that account and tells you; **Try again** restarts it.

## Common rules

A rule of the **Default** profile applies to every profile. Each one can turn it off or adapt it. Only payments into wallets are set in each profile.

---

[Documentation](README.md) · **Next:** [Settings](settings.md) · [E-mail](email.md)
