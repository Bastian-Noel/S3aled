export const cryptoManifestVersion = 1;

export interface CryptoManifest {
  version: typeof cryptoManifestVersion;
  algorithm: "AES-GCM";
  chunkSizeBytes: number;
}

export interface EncryptedChunk {
  index: number;
  iv: string;
  ciphertext: Uint8Array;
}

export interface CryptoChunkManifest {
  index: number;
  iv: string;
  plaintextSizeBytes: number;
  ciphertextSizeBytes: number;
}

export interface EncryptedPayload {
  manifest: {
    manifestVersion: 1;
    algorithm: "AES-GCM";
    chunkSizeBytes: number;
    encryptedSizeBytes: number;
    originalSizeBytes: number;
    ivStrategy: "per-chunk-random";
    chunks: CryptoChunkManifest[];
  };
  chunks: EncryptedChunk[];
}

export interface EncryptedBlobPayload {
  manifest: EncryptedPayload["manifest"];
  blob: Blob;
}

export interface EncryptedOwnerKeyVault {
  version: 1;
  publicKeySpki: string;
  encryptedPrivateKey: string;
  salt: string;
  iv: string;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  cipher: "AES-GCM";
}

export interface UnlockedOwnerKeyVault {
  publicKey: CryptoKey;
  privateKey: CryptoKey;
}

const ownerVaultAdditionalData = new TextEncoder().encode("s3aled-owner-key-v1");

export async function createEncryptedOwnerKeyVault(
  password: string,
  iterations = 600_000,
): Promise<EncryptedOwnerKeyVault> {
  const pair = await crypto.subtle.generateKey(
    { name: "RSA-OAEP", modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["encrypt", "decrypt"],
  );
  const [publicKey, privateKey] = [pair.publicKey, pair.privateKey];
  const publicKeySpki = bytesToBase64Url(new Uint8Array(await crypto.subtle.exportKey("spki", publicKey)));
  const privateKeyBytes = new Uint8Array(await crypto.subtle.exportKey("pkcs8", privateKey));
  const salt = crypto.getRandomValues(new Uint8Array(24));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const passwordKey = await derivePasswordVaultKey(password, salt, iterations);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv), additionalData: toArrayBuffer(ownerVaultAdditionalData), tagLength: 128 },
    passwordKey,
    toArrayBuffer(privateKeyBytes),
  );
  privateKeyBytes.fill(0);
  return {
    version: 1,
    publicKeySpki,
    encryptedPrivateKey: bytesToBase64Url(new Uint8Array(encrypted)),
    salt: bytesToBase64Url(salt),
    iv: bytesToBase64Url(iv),
    kdf: "PBKDF2-SHA256",
    iterations,
    cipher: "AES-GCM",
  };
}

export async function unlockOwnerKeyVault(
  vault: EncryptedOwnerKeyVault,
  password: string,
): Promise<UnlockedOwnerKeyVault> {
  validateOwnerVault(vault);
  const passwordKey = await derivePasswordVaultKey(password, base64UrlToBytes(vault.salt), vault.iterations);
  let decrypted: ArrayBuffer;
  try {
    decrypted = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(base64UrlToBytes(vault.iv)),
        additionalData: toArrayBuffer(ownerVaultAdditionalData),
        tagLength: 128,
      },
      passwordKey,
      toArrayBuffer(base64UrlToBytes(vault.encryptedPrivateKey)),
    );
  } catch {
    throw new Error("OWNER_VAULT_PASSWORD_INVALID");
  }
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    decrypted,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["decrypt"],
  );
  new Uint8Array(decrypted).fill(0);
  const publicKey = await importOwnerPublicKey(vault.publicKeySpki);
  return { publicKey, privateKey };
}

export async function reencryptOwnerKeyVault(
  vault: EncryptedOwnerKeyVault,
  currentPassword: string,
  newPassword: string,
  iterations = vault.iterations,
): Promise<EncryptedOwnerKeyVault> {
  validateOwnerVault(vault);
  const privateKeyBytes = await decryptVaultPrivateKeyBytes(vault, currentPassword);
  const salt = crypto.getRandomValues(new Uint8Array(24));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const passwordKey = await derivePasswordVaultKey(newPassword, salt, iterations);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv), additionalData: toArrayBuffer(ownerVaultAdditionalData), tagLength: 128 },
    passwordKey,
    toArrayBuffer(privateKeyBytes),
  );
  privateKeyBytes.fill(0);
  return {
    ...vault,
    encryptedPrivateKey: bytesToBase64Url(new Uint8Array(encrypted)),
    salt: bytesToBase64Url(salt),
    iv: bytesToBase64Url(iv),
    iterations,
  };
}

export async function importOwnerPublicKey(publicKeySpki: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "spki",
    toArrayBuffer(base64UrlToBytes(publicKeySpki)),
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"],
  );
}

export async function wrapContentKeyForOwner(
  contentKey: CryptoKey,
  ownerPublicKey: CryptoKey | string,
): Promise<string> {
  const publicKey = typeof ownerPublicKey === "string" ? await importOwnerPublicKey(ownerPublicKey) : ownerPublicKey;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", contentKey));
  const wrapped = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, publicKey, toArrayBuffer(raw));
  raw.fill(0);
  return bytesToBase64Url(new Uint8Array(wrapped));
}

export async function unwrapContentKeyForOwner(
  ownerWrappedCek: string,
  ownerPrivateKey: CryptoKey,
): Promise<CryptoKey> {
  const raw = new Uint8Array(await crypto.subtle.decrypt(
    { name: "RSA-OAEP" },
    ownerPrivateKey,
    toArrayBuffer(base64UrlToBytes(ownerWrappedCek)),
  ));
  try {
    return await crypto.subtle.importKey("raw", toArrayBuffer(raw), { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
  } finally {
    raw.fill(0);
  }
}

/** Encrypts a short opaque value (share fragment or public-link token) for its owner. */
export async function encryptSecretForOwner(
  secret: string,
  ownerPublicKey: CryptoKey | string,
): Promise<string> {
  const publicKey = typeof ownerPublicKey === "string" ? await importOwnerPublicKey(ownerPublicKey) : ownerPublicKey;
  const bytes = new TextEncoder().encode(secret);
  if (bytes.byteLength > 190) throw new Error("OWNER_SECRET_TOO_LARGE");
  try {
    const encrypted = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, publicKey, toArrayBuffer(bytes));
    return bytesToBase64Url(new Uint8Array(encrypted));
  } finally {
    bytes.fill(0);
  }
}

/** Decrypts an owner-only opaque value without ever involving the application server. */
export async function decryptSecretForOwner(
  encryptedSecret: string,
  ownerPrivateKey: CryptoKey,
): Promise<string> {
  const decrypted = new Uint8Array(await crypto.subtle.decrypt(
    { name: "RSA-OAEP" },
    ownerPrivateKey,
    toArrayBuffer(base64UrlToBytes(encryptedSecret)),
  ));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(decrypted);
  } finally {
    decrypted.fill(0);
  }
}

export function generateShareFragmentSecret(): string {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function wrappingKeyFromShareFragment(secret: string): Promise<CryptoKey> {
  return importAesKwKey(secret);
}

async function derivePasswordVaultKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  if (password.length < 10) throw new Error("OWNER_VAULT_PASSWORD_TOO_SHORT");
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password.normalize("NFKC")),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: toArrayBuffer(salt), iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function validateOwnerVault(vault: EncryptedOwnerKeyVault): void {
  if (vault.version !== 1 || vault.kdf !== "PBKDF2-SHA256" || vault.cipher !== "AES-GCM" || vault.iterations < 300_000) {
    throw new Error("OWNER_VAULT_UNSUPPORTED");
  }
}

async function decryptVaultPrivateKeyBytes(
  vault: EncryptedOwnerKeyVault,
  password: string,
): Promise<Uint8Array> {
  const passwordKey = await derivePasswordVaultKey(password, base64UrlToBytes(vault.salt), vault.iterations);
  try {
    return new Uint8Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(base64UrlToBytes(vault.iv)), additionalData: toArrayBuffer(ownerVaultAdditionalData), tagLength: 128 },
      passwordKey,
      toArrayBuffer(base64UrlToBytes(vault.encryptedPrivateKey)),
    ));
  } catch {
    throw new Error("OWNER_VAULT_PASSWORD_INVALID");
  }
}

export async function generateContentEncryptionKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
}

export async function exportRawKeyBase64Url(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", key);
  return bytesToBase64Url(new Uint8Array(raw));
}

export async function importAesGcmKey(
  rawBase64Url: string,
): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    toArrayBuffer(base64UrlToBytes(rawBase64Url)),
    { name: "AES-GCM" },
    true,
    ["encrypt", "decrypt"],
  );
}

export async function generateWrappingKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-KW", length: 256 }, true, [
    "wrapKey",
    "unwrapKey",
  ]);
}

export async function exportRawWrappingKeyBase64Url(
  key: CryptoKey,
): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", key);
  return bytesToBase64Url(new Uint8Array(raw));
}

export async function importAesKwKey(rawBase64Url: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    toArrayBuffer(base64UrlToBytes(rawBase64Url)),
    "AES-KW",
    true,
    ["wrapKey", "unwrapKey"],
  );
}

export async function wrapContentKeyBase64Url(
  key: CryptoKey,
  wrappingKey: CryptoKey,
): Promise<string> {
  const wrapped = await crypto.subtle.wrapKey(
    "raw",
    key,
    wrappingKey,
    "AES-KW",
  );
  return bytesToBase64Url(new Uint8Array(wrapped));
}

export async function unwrapContentKeyBase64Url(
  wrappedBase64Url: string,
  wrappingKey: CryptoKey,
): Promise<CryptoKey> {
  return crypto.subtle.unwrapKey(
    "raw",
    toArrayBuffer(base64UrlToBytes(wrappedBase64Url)),
    wrappingKey,
    "AES-KW",
    { name: "AES-GCM" },
    true,
    ["encrypt", "decrypt"],
  );
}

export async function encryptBytesByChunk(
  plaintext: Uint8Array,
  key: CryptoKey,
  chunkSizeBytes: number,
  onProgress?: (doneBytes: number, totalBytes: number) => void,
): Promise<EncryptedPayload> {
  const chunks: EncryptedChunk[] = [];
  const manifestChunks: CryptoChunkManifest[] = [];
  let encryptedSizeBytes = 0;
  let protectedSizeBytes = 0;

  for (
    let offset = 0, index = 0;
    offset < plaintext.byteLength;
    offset += chunkSizeBytes, index += 1
  ) {
    const chunk = plaintext.slice(offset, offset + chunkSizeBytes);
    // AES-GCM requires a unique IV per key/chunk pair; random 96-bit IVs are the WebCrypto sweet spot.
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: toArrayBuffer(iv) },
        key,
        toArrayBuffer(chunk),
      ),
    );
    encryptedSizeBytes += ciphertext.byteLength;
    manifestChunks.push({
      index,
      iv: bytesToBase64Url(iv),
      plaintextSizeBytes: chunk.byteLength,
      ciphertextSizeBytes: ciphertext.byteLength,
    });
    chunks.push({
      index,
      iv: bytesToBase64Url(iv),
      ciphertext,
    });
    protectedSizeBytes += chunk.byteLength;
    onProgress?.(protectedSizeBytes, plaintext.byteLength);
  }

  return {
    manifest: {
      manifestVersion: 1,
      algorithm: "AES-GCM",
      chunkSizeBytes,
      encryptedSizeBytes,
      originalSizeBytes: plaintext.byteLength,
      ivStrategy: "per-chunk-random",
      chunks: manifestChunks,
    },
    chunks,
  };
}

/** Encrypts a Blob one slice at a time, avoiding a second full plaintext copy in memory. */
export async function encryptBlobByChunk(
  plaintext: Blob,
  key: CryptoKey,
  chunkSizeBytes = 8 * 1024 ** 2,
  onProgress?: (doneBytes: number, totalBytes: number) => void,
  signal?: AbortSignal,
): Promise<EncryptedBlobPayload> {
  const blobParts: BlobPart[] = [];
  const manifestChunks: CryptoChunkManifest[] = [];
  let encryptedSizeBytes = 0;
  for (let offset = 0, index = 0; offset < plaintext.size; offset += chunkSizeBytes, index += 1) {
    signal?.throwIfAborted();
    const chunk = new Uint8Array(await plaintext.slice(offset, Math.min(plaintext.size, offset + chunkSizeBytes)).arrayBuffer());
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv: toArrayBuffer(iv) }, key, toArrayBuffer(chunk));
    chunk.fill(0);
    const ciphertext = new Uint8Array(encrypted);
    blobParts.push(ciphertext);
    encryptedSizeBytes += ciphertext.byteLength;
    manifestChunks.push({
      index,
      iv: bytesToBase64Url(iv),
      plaintextSizeBytes: Math.min(chunkSizeBytes, plaintext.size - offset),
      ciphertextSizeBytes: ciphertext.byteLength,
    });
    onProgress?.(Math.min(plaintext.size, offset + chunkSizeBytes), plaintext.size);
  }
  return {
    blob: new Blob(blobParts, { type: "application/octet-stream" }),
    manifest: {
      manifestVersion: 1,
      algorithm: "AES-GCM",
      chunkSizeBytes,
      encryptedSizeBytes,
      originalSizeBytes: plaintext.size,
      ivStrategy: "per-chunk-random",
      chunks: manifestChunks,
    },
  };
}

export async function decryptJoinedEncryptedBytes(
  ciphertext: Uint8Array,
  manifest: EncryptedPayload["manifest"],
  key: CryptoKey,
  onProgress?: (doneBytes: number, totalBytes: number) => void,
): Promise<Uint8Array> {
  const plaintext = new Uint8Array(manifest.originalSizeBytes);
  let encryptedOffset = 0;
  let plaintextOffset = 0;

  for (const chunk of [...manifest.chunks].sort((a, b) => a.index - b.index)) {
    const encryptedChunk = ciphertext.slice(
      encryptedOffset,
      encryptedOffset + chunk.ciphertextSizeBytes,
    );
    const decrypted = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: toArrayBuffer(base64UrlToBytes(chunk.iv)) },
        key,
        toArrayBuffer(encryptedChunk),
      ),
    );
    plaintext.set(decrypted, plaintextOffset);
    encryptedOffset += chunk.ciphertextSizeBytes;
    plaintextOffset += decrypted.byteLength;
    onProgress?.(plaintextOffset, manifest.originalSizeBytes);
  }

  return plaintext;
}

export async function decryptBytesByChunk(
  payload: EncryptedPayload,
  key: CryptoKey,
): Promise<Uint8Array> {
  const plaintext = new Uint8Array(payload.manifest.originalSizeBytes);
  let offset = 0;

  for (const chunk of payload.chunks.sort((a, b) => a.index - b.index)) {
    const decrypted = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: toArrayBuffer(base64UrlToBytes(chunk.iv)) },
        key,
        toArrayBuffer(chunk.ciphertext),
      ),
    );
    plaintext.set(decrypted, offset);
    offset += decrypted.byteLength;
  }

  return plaintext;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  // WebCrypto overloads reject ArrayBufferLike in strict TypeScript configurations.
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

export function joinEncryptedChunks(payload: EncryptedPayload): Uint8Array {
  const output = new Uint8Array(payload.manifest.encryptedSizeBytes);
  let offset = 0;
  for (const chunk of payload.chunks.sort((a, b) => a.index - b.index)) {
    output.set(chunk.ciphertext, offset);
    offset += chunk.ciphertext.byteLength;
  }
  return output;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  const binary = String.fromCharCode(...bytes);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function base64UrlToBytes(value: string): Uint8Array {
  const padded = value
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
