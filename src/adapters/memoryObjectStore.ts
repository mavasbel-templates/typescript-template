/** MemoryObjectStore: objects held in a Map for the life of the process. */

import { createHash } from "node:crypto";
import { MissingError } from "../core/errors.js";
import { validateBucket, validateKey } from "../core/keys.js";
import type { ObjectStorePort, StoredObject } from "../ports/objectStorePort.js";

export class MemoryObjectStore implements ObjectStorePort {
  readonly #objects = new Map<string, StoredObject>();

  putObject(bucket: string, key: string, body: Uint8Array, contentType: string): string {
    const etag = createHash("sha256").update(body).digest("hex");
    this.#objects.set(`${validateBucket(bucket)}/${validateKey(key)}`, { body, contentType, etag });
    return etag;
  }

  getObject(bucket: string, key: string): StoredObject {
    const object = this.#objects.get(`${validateBucket(bucket)}/${validateKey(key)}`);
    if (object === undefined) {
      throw new MissingError("error.object_missing", { bucket, key });
    }
    return object;
  }
}
