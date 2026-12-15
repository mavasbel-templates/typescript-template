/** MemoryStore: keys held in a Map for the life of the process. */

import { validateKey } from "../core/keys.js";
import type { StorePort } from "../ports/storePort.js";

export class MemoryStore implements StorePort {
  readonly #values = new Map<string, Uint8Array>();

  get(key: string): Uint8Array | undefined {
    return this.#values.get(validateKey(key));
  }

  put(key: string, value: Uint8Array): void {
    this.#values.set(validateKey(key), value);
  }

  delete(key: string): boolean {
    return this.#values.delete(validateKey(key));
  }

  list(prefix: string): string[] {
    return [...this.#values.keys()].filter((key) => key.startsWith(prefix)).sort();
  }
}
