/** FileObjectStore: `<root>/<bucket>/<key>` plus a `<key>.meta.json` sidecar with the content type. */

import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BadInputError, MissingError, isRecord, parseJson } from "../core/errors.js";
import { validateBucket, validateKey } from "../core/keys.js";
import type { ObjectStorePort, StoredObject } from "../ports/objectStorePort.js";

function writeAtomic(path: string, data: Uint8Array | string): void {
  const temp = `${path}~${randomUUID()}`;
  writeFileSync(temp, data);
  renameSync(temp, path);
}

export class FileObjectStore implements ObjectStorePort {
  readonly #root: string;

  constructor(root: string) {
    this.#root = root;
  }

  #path(bucket: string, key: string): string {
    validateBucket(bucket);
    validateKey(key);
    if (!existsSync(this.#root)) {
      throw new MissingError("error.store_root_missing", { root: this.#root });
    }
    return join(this.#root, bucket, key);
  }

  putObject(bucket: string, key: string, body: Uint8Array, contentType: string): string {
    const path = this.#path(bucket, key);
    mkdirSync(dirname(path), { recursive: true });
    writeAtomic(path, body);
    writeAtomic(`${path}.meta.json`, JSON.stringify({ contentType }));
    return createHash("sha256").update(body).digest("hex");
  }

  getObject(bucket: string, key: string): StoredObject {
    const path = this.#path(bucket, key);
    const meta = `${path}.meta.json`;
    // The sidecar is written after the body, so it marks a complete object.
    if (!existsSync(meta)) {
      throw new MissingError("error.object_missing", { bucket, key });
    }
    const vars = { bucket, key };
    // Stryker disable next-line StringLiteral: with encoding "" readFileSync returns a Buffer and JSON.parse applies ToString, which decodes UTF-8, so the result is identical.
    const text = readFileSync(meta, "utf8");
    const data = parseJson(text);
    if (!isRecord(data) || typeof data["contentType"] !== "string") {
      throw new BadInputError("error.object_meta_malformed", vars);
    }
    const body = readFileSync(path);
    return { body, contentType: data["contentType"], etag: createHash("sha256").update(body).digest("hex") };
  }
}
