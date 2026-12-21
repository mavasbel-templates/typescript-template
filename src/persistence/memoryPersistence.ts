/** MemoryPersistence: in-process PersistencePort for tests and the memory backend. */

import type { GreetingRecord, PersistencePort } from "../ports/persistencePort.js";

export class MemoryPersistence implements PersistencePort {
  readonly #records = new Map<string, GreetingRecord>();

  async save(record: GreetingRecord): Promise<void> {
    this.#records.set(record.id, { ...record });
  }

  async findById(id: string): Promise<GreetingRecord | undefined> {
    return this.#records.get(id);
  }

  async list(): Promise<GreetingRecord[]> {
    return [...this.#records.values()].sort((left, right) => left.id.localeCompare(right.id));
  }

  async close(): Promise<void> {
    this.#records.clear();
  }
}
