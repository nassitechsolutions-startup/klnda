import type { ObjectStore, StoredObject } from '../../src/lib/objectStorage.js'

/**
 * An in-memory bucket standing in for R2, so the route tests drive the real image and KYC stores
 * without a network or credentials. It records what the application asked for, and can be told to
 * fail a given upload to exercise the clean-up paths.
 */
export class MemoryObjectStore implements ObjectStore {
  readonly objects = new Map<string, { body: Buffer; contentType: string; cacheControl?: string; lastModified: Date }>()
  readonly deleted: string[] = []
  readonly signed: { key: string; expiresInSeconds: number; contentType: string; contentDisposition: string }[] = []
  /** 1-based: the nth put() throws instead of storing. */
  failOnPutNumber: number | undefined
  private puts = 0

  async put({ key, body, contentType, cacheControl }: { key: string; body: Buffer; contentType: string; cacheControl?: string }): Promise<void> {
    this.puts += 1
    if (this.failOnPutNumber === this.puts) throw new Error('simulated storage outage')
    this.objects.set(key, { body, contentType, cacheControl, lastModified: new Date() })
  }

  async list(prefix: string): Promise<StoredObject[]> {
    return [...this.objects.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, object]) => ({ key, lastModified: object.lastModified }))
  }

  /** Test-only: backdates an object, so a sweep can be shown what a day-old orphan looks like. */
  age(key: string, lastModified: Date): void {
    const object = this.objects.get(key)
    if (!object) throw new Error(`no object at ${key}`)
    object.lastModified = lastModified
  }

  async delete(key: string): Promise<void> {
    this.deleted.push(key)
    this.objects.delete(key)
  }

  async signedReadUrl(params: { key: string; expiresInSeconds: number; contentType: string; contentDisposition: string }): Promise<string> {
    this.signed.push(params)
    return `https://signed.r2.test/${params.key}?expires=${params.expiresInSeconds}`
  }
}
