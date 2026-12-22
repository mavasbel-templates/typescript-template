/**
 * DrizzlePersistence: reference PersistencePort adapter on Drizzle ORM with
 * the built-in `node:sqlite` database and Drizzle SQL migrations.
 */

import { DatabaseSync } from "node:sqlite";
import { asc, eq } from "drizzle-orm";
import { drizzle, type SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import { migrate } from "drizzle-orm/sqlite-proxy/migrator";
import { AppError, BadInputError, MissingError } from "@/core/errors.js";
import type { GreetingRecord, PersistencePort } from "@/ports/persistencePort.js";
import {
  failureReason,
  toGreetingRecord,
  toGreetingRow,
} from "@/persistence/greetingMapper.js";
import { greetings, type GreetingRow } from "@/persistence/schema.js";

type DrizzleDatabase = SqliteRemoteDatabase;

function executeSqlite(
  sqlite: DatabaseSync,
  query: string,
  params: unknown[],
  method: "run" | "all" | "values" | "get",
): { rows: unknown[] } {
  const statement = sqlite.prepare(query);
  // Stryker disable next-line ConditionalExpression,StringLiteral,BlockStatement: node:sqlite executes the same statement through all(); run() returns no rows and Drizzle ignores the returned rows, so the mutated branch behaves identically.
  if (method === "run") {
    statement.run(...(params as (string | number | null)[]));
    // Stryker disable next-line ArrayDeclaration,ObjectLiteral: Drizzle ignores the rows returned by run(), so the mutated return value is equivalent.
    return { rows: [] };
  }
  const rows = statement.all(...(params as (string | number | null)[]));
  if (method === "get") {
    const first = rows[0];
    return { rows: (first === undefined ? undefined : Object.values(first)) as unknown[] };
  }
  // Drizzle's SQLite proxy expects positional value arrays for `all`, `values` and `get`.
  return { rows: rows.map((row) => Object.values(row)) };
}

export class DrizzlePersistence implements PersistencePort {
  readonly #path: string;
  readonly #migrationsFolder: string;
  #sqlite: DatabaseSync | undefined;
  #connecting: Promise<DrizzleDatabase> | undefined;

  constructor(path: string, migrationsFolder: string) {
    this.#path = path;
    this.#migrationsFolder = migrationsFolder;
  }

  async #open(): Promise<DrizzleDatabase> {
    let sqlite: DatabaseSync;
    try {
      sqlite = new DatabaseSync(this.#path);
    } catch {
      throw new MissingError("error.database_unreachable", { path: this.#path });
    }
    const database = drizzle(async (query, params, method) => executeSqlite(sqlite, query, params, method));
    try {
      await migrate(
        database,
        async (queries) => {
          for (const query of queries) {
            sqlite.exec(query);
          }
        },
        { migrationsFolder: this.#migrationsFolder },
      );
    } catch (error: unknown) {
      sqlite.close();
      throw new BadInputError("error.migration_failed", { reason: failureReason(error) });
    }
    this.#sqlite = sqlite;
    return database;
  }

  async #ready(): Promise<DrizzleDatabase> {
    this.#connecting ??= this.#open();
    try {
      return await this.#connecting;
    } catch (error: unknown) {
      this.#connecting = undefined;
      throw error;
    }
  }

  async #run<T>(action: (database: DrizzleDatabase) => Promise<T>): Promise<T> {
    try {
      return await action(await this.#ready());
    } catch (error: unknown) {
      throw error instanceof AppError
        ? error
        : new MissingError("error.persistence_failed", { reason: failureReason(error) });
    }
  }

  async save(record: GreetingRecord): Promise<void> {
    await this.#run(async (database) => {
      const row = toGreetingRow(record);
      await database
        .insert(greetings)
        .values(row)
        .onConflictDoUpdate({ target: greetings.id, set: row })
        .run();
    });
  }

  async findById(id: string): Promise<GreetingRecord | undefined> {
    return this.#run(async (database) => {
      const row: GreetingRow | undefined = await database
        .select()
        .from(greetings)
        .where(eq(greetings.id, id))
        .get();
      return row === undefined ? undefined : toGreetingRecord(row);
    });
  }

  async list(): Promise<GreetingRecord[]> {
    return this.#run(async (database) => {
      const rows: GreetingRow[] = await database.select().from(greetings).orderBy(asc(greetings.id)).all();
      return rows.map(toGreetingRecord);
    });
  }

  async close(): Promise<void> {
    this.#connecting = undefined;
    const sqlite = this.#sqlite;
    this.#sqlite = undefined;
    if (sqlite !== undefined) {
      sqlite.close();
    }
  }
}
