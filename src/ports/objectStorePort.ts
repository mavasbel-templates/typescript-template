/** ObjectStorePort (S3-shape): bucketed objects with content type and sha256 etag. */

export interface StoredObject {
  readonly body: Uint8Array;
  readonly contentType: string;
  readonly etag: string;
}

export interface ObjectStorePort {
  /** Returns the etag (sha256 hex of the body). */
  putObject(bucket: string, key: string, body: Uint8Array, contentType: string): string;
  getObject(bucket: string, key: string): StoredObject;
}
