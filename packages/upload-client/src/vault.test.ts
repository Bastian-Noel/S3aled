import { describe, expect, it } from "vitest";
import type { JsonTransport } from "@s3aled/client-core";
import { createEncryptedOwnerKeyVault, unlockOwnerKeyVault, type EncryptedOwnerKeyVault } from "@s3aled/crypto";
import { OwnerKeyVaultApi } from "./vault.js";

/** Remembers the vault the way the server does. */
function fakeServer(initial: EncryptedOwnerKeyVault) {
  const state = { vault: initial };
  const transport = {
    async request(path: string, options?: { body?: { reencryptedKeyVault?: EncryptedOwnerKeyVault } }): Promise<unknown> {
      if (path === "/v2/me/key-vault") return { keyVault: state.vault };
      if (options?.body?.reencryptedKeyVault) state.vault = options.body.reencryptedKeyVault;
      return undefined;
    },
  } as unknown as JsonTransport;
  return { state, api: new OwnerKeyVaultApi(transport) };
}

describe("owner key vault and password changes", () => {
  it("follows an ordinary password change", async () => {
    const { state, api } = fakeServer(await createEncryptedOwnerKeyVault("first long password"));
    await api.changeAccountPassword("first long password", "second long password");
    await expect(unlockOwnerKeyVault(state.vault, "second long password")).resolves.toBeDefined();
    await expect(unlockOwnerKeyVault(state.vault, "first long password")).rejects.toThrow("OWNER_VAULT_PASSWORD_INVALID");
  });

  it("does not block the change after an administrator's reset, and keeps the old password able to open the vault", async () => {
    const { state, api } = fakeServer(await createEncryptedOwnerKeyVault("before the reset"));
    await api.changeAccountPassword("temporary from the admin", "chosen by the owner");
    await expect(unlockOwnerKeyVault(state.vault, "before the reset")).resolves.toBeDefined();
  });
});
