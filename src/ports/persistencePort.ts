/** PersistencePort: dedicated persistence contract for the greeting aggregate. */

/** Abstraction record stored by every PersistencePort adapter. */
export interface GreetingRecord {
  readonly id: string;
  readonly name: string;
  readonly locale: string;
  readonly message: string;
  readonly createdAt: string;
}

export interface PersistencePort {
  /** Inserts or replaces the record with the same id. */
  save(record: GreetingRecord): Promise<void>;
  findById(id: string): Promise<GreetingRecord | undefined>;
  /** Every record ordered by id ascending. */
  list(): Promise<GreetingRecord[]>;
  /** Releases the connection or state; safe to call more than once. */
  close(): Promise<void>;
}
