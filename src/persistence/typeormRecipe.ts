/**
 * TypeOrmPersistence: tested extension recipe for a TypeORM repository.
 * Not wired: the template does not install TypeORM. Inject a generated
 * repository (`dataSource.getRepository(GreetingEntity)`) whose shape matches
 * the subset below.
 */

import { MissingError } from "@/core/errors.js";
import type { GreetingRecord, PersistencePort } from "@/ports/persistencePort.js";
import { failureReason, toGreetingRecord, toGreetingRow } from "@/persistence/greetingMapper.js";

export interface TypeOrmGreetingEntity {
  readonly id: string;
  readonly name: string;
  readonly locale: string;
  readonly message: string;
  readonly createdAt: string;
}

export interface TypeOrmGreetingRepository {
  save(entity: TypeOrmGreetingEntity): Promise<TypeOrmGreetingEntity>;
  findOneBy(where: { id: string }): Promise<TypeOrmGreetingEntity | null>;
  find(options: { order: { id: "ASC" | "DESC" } }): Promise<TypeOrmGreetingEntity[]>;
}

function persistenceError(error: unknown): MissingError {
  return new MissingError("error.persistence_failed", { reason: failureReason(error) });
}

export class TypeOrmPersistence implements PersistencePort {
  readonly #repository: TypeOrmGreetingRepository;

  constructor(repository: TypeOrmGreetingRepository) {
    this.#repository = repository;
  }

  async save(record: GreetingRecord): Promise<void> {
    try {
      await this.#repository.save(toGreetingRow(record));
    } catch (error: unknown) {
      throw persistenceError(error);
    }
  }

  async findById(id: string): Promise<GreetingRecord | undefined> {
    try {
      const entity = await this.#repository.findOneBy({ id });
      return entity === null ? undefined : toGreetingRecord(entity);
    } catch (error: unknown) {
      throw persistenceError(error);
    }
  }

  async list(): Promise<GreetingRecord[]> {
    try {
      const entities = await this.#repository.find({ order: { id: "ASC" } });
      return entities.map(toGreetingRecord);
    } catch (error: unknown) {
      throw persistenceError(error);
    }
  }

  async close(): Promise<void> {
    // The injected DataSource owns connection lifetime; nothing adapter-specific to close.
  }
}
