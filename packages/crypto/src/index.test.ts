import { describe, expect, it } from "vitest";
import {
  decryptBytesByChunk,
  encryptBytesByChunk,
  exportRawKeyBase64Url,
  generateContentEncryptionKey,
  importAesGcmKey,
  joinEncryptedChunks,
  createEncryptedOwnerKeyVault,
  unlockOwnerKeyVault,
  wrapContentKeyForOwner,
  unwrapContentKeyForOwner,
  encryptSecretForOwner,
  decryptSecretForOwner,
} from "./index.js";

describe("client-side chunk encryption", () => {
  it("encrypts and decrypts bytes with AES-GCM chunks", async () => {
    const key = await generateContentEncryptionKey();
    const plaintext = new TextEncoder().encode("S3aled encrypted upload payload");

    const encrypted = await encryptBytesByChunk(plaintext, key, 8);
    expect(encrypted.manifest).toMatchObject({
      manifestVersion: 1,
      algorithm: "AES-GCM",
      chunkSizeBytes: 8,
      originalSizeBytes: plaintext.byteLength,
      ivStrategy: "per-chunk-random",
    });
    expect(joinEncryptedChunks(encrypted).byteLength).toBe(encrypted.manifest.encryptedSizeBytes);

    const decrypted = await decryptBytesByChunk(encrypted, key);
    expect(new TextDecoder().decode(decrypted)).toBe("S3aled encrypted upload payload");
  });

  it("exports and imports a content key without changing decryption", async () => {
    const key = await generateContentEncryptionKey();
    const raw = await exportRawKeyBase64Url(key);
    const imported = await importAesGcmKey(raw);
    const plaintext = new TextEncoder().encode("key roundtrip");

    const encrypted = await encryptBytesByChunk(plaintext, imported, 4);
    const decrypted = await decryptBytesByChunk(encrypted, key);

    expect(new TextDecoder().decode(decrypted)).toBe("key roundtrip");
  });

  it("keeps the owner private key encrypted behind the local password", async () => {
    const vault = await createEncryptedOwnerKeyVault("a strong local password", 300_000);
    expect(vault.encryptedPrivateKey).not.toContain("PRIVATE KEY");
    await expect(unlockOwnerKeyVault(vault, "wrong local password")).rejects.toThrow(
      "OWNER_VAULT_PASSWORD_INVALID",
    );
    const owner = await unlockOwnerKeyVault(vault, "a strong local password");
    const wrappedLinkSecret = await encryptSecretForOwner("fragment-secret#never-on-server", vault.publicKeySpki);
    expect(wrappedLinkSecret).not.toContain("fragment-secret");
    await expect(decryptSecretForOwner(wrappedLinkSecret, owner.privateKey)).resolves.toBe("fragment-secret#never-on-server");
    const contentKey = await generateContentEncryptionKey();
    const wrapped = await wrapContentKeyForOwner(contentKey, vault.publicKeySpki);
    const unwrapped = await unwrapContentKeyForOwner(wrapped, owner.privateKey);
    const plaintext = new TextEncoder().encode("owner-only secret");
    const encrypted = await encryptBytesByChunk(plaintext, contentKey, 8);
    const decrypted = await decryptBytesByChunk(encrypted, unwrapped);
    expect(new TextDecoder().decode(decrypted)).toBe("owner-only secret");
  }, 30_000);
});
