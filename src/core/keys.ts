/**
 * Store key and bucket grammar (pure).
 */

import { BadInputError } from "@/core/errors.js";

const KEY = /^[\w.-]+(?:\/[\w.-]+)*$/;
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

export function isValidKey(key: string): boolean {
  return KEY.test(key) && !key.split("/").some((segment) => segment === "." || segment === "..");
}

export function validateKey(key: string): string {
  if (!isValidKey(key)) {
    throw new BadInputError("error.key_invalid", { key });
  }
  return key;
}

export function validateBucket(bucket: string): string {
  if (!BUCKET.test(bucket)) {
    throw new BadInputError("error.bucket_invalid", { bucket });
  }
  return bucket;
}
