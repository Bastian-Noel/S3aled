import { describe, expect, it } from "vitest";
import { S3ObjectStorage } from "./index.js";

describe("S3ObjectStorage presigned upload constraints", () => {
  const storage = new S3ObjectStorage({
    endpoint: "https://storage.example.invalid",
    region: "auto",
    bucket: "test-bucket",
    accessKeyId: "test-access-key",
    secretAccessKey: "test-secret-key",
    forcePathStyle: true,
  });

  it("signs the exact length and content type for a direct PUT", async () => {
    const signed = await storage.createPresignedPutUrl({
      objectKey: "owner/file.pdf",
      contentType: "application/pdf",
      contentLength: 12,
      expiresInSeconds: 300,
    });
    const signedHeaders = new URL(signed.url).searchParams.get(
      "X-Amz-SignedHeaders",
    );
    expect(signedHeaders?.split(";")).toEqual([
      "content-length",
      "content-type",
      "host",
    ]);
  });

  it("signs the exact length for each multipart part", async () => {
    const signed = await storage.createPresignedUploadPartUrl({
      objectKey: "owner/archive.bin",
      multipartUploadId: "multipart-id",
      partNumber: 2,
      contentLength: 5 * 1024 ** 2,
      expiresInSeconds: 300,
    });
    const signedHeaders = new URL(signed.url).searchParams.get(
      "X-Amz-SignedHeaders",
    );
    expect(signedHeaders?.split(";")).toContain("content-length");
  });
});
