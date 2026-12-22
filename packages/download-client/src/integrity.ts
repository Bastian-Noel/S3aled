import { createSHA256, type IHasher } from "hash-wasm";

export class IntegrityVerifier {
  private sha256: IHasher | undefined;
  private crc = 0xffffffff;

  private constructor(private readonly expected?: { sha256?: string; crc32c?: string }) {}

  static async create(expected?: { sha256?: string; crc32c?: string }): Promise<IntegrityVerifier> {
    const verifier = new IntegrityVerifier(expected);
    if (expected?.sha256) {
      verifier.sha256 = await createSHA256();
      verifier.sha256.init();
    }
    return verifier;
  }

  update(bytes: Uint8Array): void {
    this.sha256?.update(bytes);
    if (this.expected?.crc32c) this.crc = updateCrc32c(this.crc, bytes);
  }

  verify(): boolean {
    if (this.expected?.sha256 && this.sha256?.digest("hex").toLowerCase() !== this.expected.sha256.toLowerCase()) return false;
    if (this.expected?.crc32c) {
      const actual = ((this.crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
      if (actual.toLowerCase() !== this.expected.crc32c.toLowerCase()) return false;
    }
    return true;
  }
}

const table = (() => {
  const output = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? 0x82f63b78 ^ (value >>> 1) : value >>> 1;
    output[index] = value >>> 0;
  }
  return output;
})();

function updateCrc32c(initial: number, bytes: Uint8Array): number {
  let crc = initial;
  for (const byte of bytes) crc = table[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return crc;
}
