/** FileStore: one file per key under `root`; atomic writes (temp file + rename). */

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { MissingError } from "../core/errors.js";
import { isValidKey, validateKey } from "../core/keys.js";
import type { StorePort } from "../ports/storePort.js";

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

export class FileStore implements StorePort {
  readonly #root: string;

  constructor(root: string) {
    this.#root = root;
  }

  #checkRoot(): void {
    if (!existsSync(this.#root)) {
      throw new MissingError("error.store_root_missing", { root: this.#root });
    }
  }

  #path(key: string): string {
    validateKey(key);
    this.#checkRoot();
    return join(this.#root, key);
  }

  get(key: string): Uint8Array | undefined {
    const path = this.#path(key);
    return isFile(path) ? readFileSync(path) : undefined;
  }

  put(key: string, value: Uint8Array): void {
    const path = this.#path(key);
    mkdirSync(dirname(path), { recursive: true });
    // "~" is outside the key grammar, so a temp file never shows up in list().
    const temp = `${path}~${randomUUID()}`;
    writeFileSync(temp, value);
    renameSync(temp, path);
  }

  delete(key: string): boolean {
    const path = this.#path(key);
    if (!isFile(path)) {
      return false;
    }
    rmSync(path);
    return true;
  }

  list(prefix: string): string[] {
    this.#checkRoot();
    // Stryker disable next-line StringLiteral: readdirSync treats encoding "" as its default "utf8" (names are returned as strings), so the result is identical.
    return readdirSync(this.#root, { recursive: true, encoding: "utf8" })
      .filter((key) => key.startsWith(prefix) && isValidKey(key) && isFile(join(this.#root, key)))
      .sort();
  }
}
