import type { JsonTransport } from "@s3aled/client-core";
import {
  createEncryptedOwnerKeyVault,
  reencryptOwnerKeyVault,
  unlockOwnerKeyVault,
  type EncryptedOwnerKeyVault,
  type UnlockedOwnerKeyVault,
} from "@s3aled/crypto";

/** Server stores only the public key and password-encrypted private key envelope. */
export class OwnerKeyVaultApi {
  constructor(private readonly transport: JsonTransport) {}

  async get(signal?: AbortSignal): Promise<EncryptedOwnerKeyVault | null> {
    const result = await this.transport.request<{ keyVault: EncryptedOwnerKeyVault | null }>("/v2/me/key-vault", signal ? { signal } : {});
    return result.keyVault;
  }

  async create(password: string, signal?: AbortSignal): Promise<EncryptedOwnerKeyVault> {
    const vault = await createEncryptedOwnerKeyVault(password);
    await this.put(vault, signal);
    return vault;
  }

  async ensure(password: string, signal?: AbortSignal): Promise<EncryptedOwnerKeyVault> {
    return (await this.get(signal)) ?? this.create(password, signal);
  }

  async unlock(password: string, signal?: AbortSignal): Promise<UnlockedOwnerKeyVault> {
    const vault = await this.get(signal);
    if (!vault) throw new Error("OWNER_KEY_VAULT_NOT_INITIALIZED");
    return unlockOwnerKeyVault(vault, password);
  }

  async put(vault: EncryptedOwnerKeyVault, signal?: AbortSignal): Promise<void> {
    await this.transport.request("/v2/me/key-vault", { method: "PUT", body: vault, ...(signal ? { signal } : {}) });
  }

  /**
   * Re-encrypts locally and submits the vault and account password change atomically. After a reset by an administrator
   * the vault still has an older password: it is kept as it is, so that the change is not blocked and that password can
   * still open what was encrypted before. The server checks the current password itself.
   */
  async changeAccountPassword(currentPassword: string, newPassword: string, signal?: AbortSignal): Promise<EncryptedOwnerKeyVault | undefined> {
    const current = await this.get(signal);
    const reencryptedKeyVault = current ? await reencryptOwnerKeyVault(current, currentPassword, newPassword).catch((error: unknown) => {
      if (error instanceof Error && error.message === "OWNER_VAULT_PASSWORD_INVALID") return current;
      throw error;
    }) : undefined;
    await this.transport.request("/v2/auth/change-password", {
      method: "POST",
      body: { currentPassword, newPassword, ...(reencryptedKeyVault ? { reencryptedKeyVault } : {}) },
      ...(signal ? { signal } : {}),
    });
    return reencryptedKeyVault;
  }
}
