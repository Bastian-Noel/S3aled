import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { ObjectMetadata, ObjectStoragePort, PresignedUrl, StoredObject } from "@s3aled/domain";

export interface S3ObjectStorageConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

export class S3ObjectStorage implements ObjectStoragePort {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: S3ObjectStorageConfig) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  async createPresignedPutUrl(input: {
    objectKey: string;
    contentType: string;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<PresignedUrl> {
    const url = await getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: input.objectKey,
        ContentType: input.contentType,
        ContentLength: input.contentLength,
      }),
      {
        expiresIn: input.expiresInSeconds,
        signableHeaders: new Set(["content-type"]),
      },
    );

    return { url, expiresAt: expiresAt(input.expiresInSeconds) };
  }

  async createPresignedGetUrl(input: {
    objectKey: string;
    expiresInSeconds: number;
    responseContentDisposition?: string;
  }): Promise<PresignedUrl> {
    const url = await getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: input.objectKey,
        ...(input.responseContentDisposition ? { ResponseContentDisposition: input.responseContentDisposition } : {}),
      }),
      { expiresIn: input.expiresInSeconds },
    );

    return { url, expiresAt: expiresAt(input.expiresInSeconds) };
  }

  async headObject(input: { objectKey: string }): Promise<ObjectMetadata> {
    const result = await this.client.send(
      new HeadObjectCommand({
        Bucket: this.bucket,
        Key: input.objectKey,
      }),
    );

    const metadata: ObjectMetadata = {
      sizeBytes: result.ContentLength ?? 0,
    };

    if (result.ETag) {
      metadata.etag = result.ETag;
    }

    if (result.LastModified) {
      metadata.lastModified = result.LastModified.toISOString();
    }

    return metadata;
  }

  async createMultipartUpload(input: {
    objectKey: string;
    contentType: string;
  }): Promise<{ multipartUploadId: string }> {
    const result = await this.client.send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: input.objectKey,
        ContentType: input.contentType,
      }),
    );

    if (!result.UploadId) {
      throw new Error("R2/S3 did not return a multipart upload id");
    }

    return { multipartUploadId: result.UploadId };
  }

  async createPresignedUploadPartUrl(input: {
    objectKey: string;
    multipartUploadId: string;
    partNumber: number;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<PresignedUrl> {
    const url = await getSignedUrl(
      this.client,
      new UploadPartCommand({
        Bucket: this.bucket,
        Key: input.objectKey,
        UploadId: input.multipartUploadId,
        PartNumber: input.partNumber,
        ContentLength: input.contentLength,
      }),
      { expiresIn: input.expiresInSeconds },
    );

    return { url, expiresAt: expiresAt(input.expiresInSeconds) };
  }

  async completeMultipartUpload(input: {
    objectKey: string;
    multipartUploadId: string;
    parts: Array<{ partNumber: number; etag: string }>;
  }): Promise<void> {
    await this.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.bucket,
        Key: input.objectKey,
        UploadId: input.multipartUploadId,
        MultipartUpload: {
          Parts: input.parts.map((part) => ({
            PartNumber: part.partNumber,
            ETag: part.etag,
          })),
        },
      }),
    );
  }

  async abortMultipartUpload(input: {
    objectKey: string;
    multipartUploadId: string;
  }): Promise<void> {
    await this.client.send(
      new AbortMultipartUploadCommand({
        Bucket: this.bucket,
        Key: input.objectKey,
        UploadId: input.multipartUploadId,
      }),
    );
  }

  async listObjects(input: { prefix?: string } = {}): Promise<StoredObject[]> {
    const objects: StoredObject[] = [];
    let continuationToken: string | undefined;

    do {
      const result = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: input.prefix,
          ContinuationToken: continuationToken,
        }),
      );

      for (const object of result.Contents ?? []) {
        if (!object.Key) continue;
        const entry: StoredObject = {
          objectKey: object.Key,
          sizeBytes: object.Size ?? 0,
        };
        if (object.LastModified) {
          entry.lastModified = object.LastModified.toISOString();
        }
        objects.push(entry);
      }

      continuationToken = result.NextContinuationToken;
    } while (continuationToken);

    return objects;
  }

  async deleteObject(input: { objectKey: string }): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: input.objectKey,
      }),
    );
  }
}

function expiresAt(seconds: number): string {
  return new Date(Date.now() + seconds * 1000).toISOString();
}
