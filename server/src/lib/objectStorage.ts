import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

/**
 * A bucket of objects, addressed by key.
 *
 * The seam between the application and Cloudflare R2, reached through its S3-compatible API. The
 * routes never see it directly: they go through the image store (public pictures) or the KYC
 * document store (private identity documents), which decide what a key looks like and who may
 * read the object.
 */
export interface ObjectStore {
  put(params: { key: string; body: Buffer; contentType: string; cacheControl?: string }): Promise<void>
  delete(key: string): Promise<void>
  /**
   * A URL that reads one object for a limited time, for a bucket nobody can read publicly. The
   * response headers are fixed in the signature, so the browser renders the file as its stored
   * type and cannot be talked into another.
   */
  signedReadUrl(params: { key: string; expiresInSeconds: number; contentType: string; contentDisposition: string }): Promise<string>
}

export interface R2BucketConfig {
  /** https://<account id>.r2.cloudflarestorage.com, or the .eu. variant for an EU-jurisdiction bucket. */
  endpoint: string
  accessKeyId: string
  secretAccessKey: string
  bucket: string
}

export class R2ObjectStore implements ObjectStore {
  private readonly client: S3Client
  private readonly bucket: string

  constructor(config: R2BucketConfig) {
    this.bucket = config.bucket
    this.client = new S3Client({
      region: 'auto',
      endpoint: config.endpoint,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      // Checksums only where the S3 API requires them. Recent SDK versions add one to every
      // request by default, and Cloudflare documents this setting for R2 so uploads do not depend
      // on R2 accepting each checksum algorithm the SDK may pick.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    })
  }

  async put({ key, body, contentType, cacheControl }: { key: string; body: Buffer; contentType: string; cacheControl?: string }): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType, CacheControl: cacheControl }),
    )
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }))
  }

  async signedReadUrl({
    key,
    expiresInSeconds,
    contentType,
    contentDisposition,
  }: {
    key: string
    expiresInSeconds: number
    contentType: string
    contentDisposition: string
  }): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentType: contentType,
        ResponseContentDisposition: contentDisposition,
        // Never kept by the browser or a proxy past the signature's own lifetime.
        ResponseCacheControl: 'private, no-store',
      }),
      { expiresIn: expiresInSeconds },
    )
  }
}
