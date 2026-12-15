/** StorePort: key-value persistence. Keys follow the grammar in core/keys.ts. */

export interface StorePort {
  get(key: string): Uint8Array | undefined;
  put(key: string, value: Uint8Array): void;
  delete(key: string): boolean;
  /** Keys starting with `prefix`, sorted. */
  list(prefix: string): string[];
}
