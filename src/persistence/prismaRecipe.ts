/**
 * PrismaPersistence: tested extension recipe for a Prisma model delegate.
 * Not wired: the template does not install Prisma. Inject a generated
 * delegate (`prismaClient.greeting`) whose shape matches the subset below.
 */

import { MissingError } from "@/core/errors.js";
import type { GreetingRecord, PersistencePort } from "@/ports/persistencePort.js";
import { failureReason, toGreetingRecord, toGreetingRow } from "@/persistence/greetingMapper.js";

export interface PrismaGreetingRow {
  readonly id: string;
  readonly name: string;
  readonly locale: string;
  readonly message: string;
  readonly createdAt: string;
}

export interface PrismaGreetingDelegate {
  findUnique(args: { where: { id: string } }): Promise<PrismaGreetingRow | null>;
  findMany(args: { orderBy: { id: "asc" | "desc" } }): Promise<PrismaGreetingRow[]>;
  upsert(args: {
    where: { id: string };
    create: PrismaGreetingRow;
    update: Omit<PrismaGreetingRow, "id">;
  }): Promise<PrismaGreetingRow>;
}

function persistenceError(error: unknown): MissingError {
  return new MissingError("error.persistence_failed", { reason: failureReason(error) });
}

export class PrismaPersistence implements PersistencePort {
  readonly #delegate: PrismaGreetingDelegate;

  constructor(delegate: PrismaGreetingDelegate) {
    this.#delegate = delegate;
  }

  async save(record: GreetingRecord): Promise<void> {
    const row = toGreetingRow(record);
    try {
      await this.#delegate.upsert({
        where: { id: row.id },
        create: row,
        update: { name: row.name, locale: row.locale, message: row.message, createdAt: row.createdAt },
      });
    } catch (error: unknown) {
      throw persistenceError(error);
    }
  }

  async findById(id: string): Promise<GreetingRecord | undefined> {
    try {
      const row = await this.#delegate.findUnique({ where: { id } });
      return row === null ? undefined : toGreetingRecord(row);
    } catch (error: unknown) {
      throw persistenceError(error);
    }
  }

  async list(): Promise<GreetingRecord[]> {
    try {
      const rows = await this.#delegate.findMany({ orderBy: { id: "asc" } });
      return rows.map(toGreetingRecord);
    } catch (error: unknown) {
      throw persistenceError(error);
    }
  }

  async close(): Promise<void> {
    // The injected PrismaClient owns connection lifetime; nothing adapter-specific to close.
  }
}
