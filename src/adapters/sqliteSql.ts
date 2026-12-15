/** SqliteSql: SqlPort on the built-in `node:sqlite`; the database opens on first use. */

import { DatabaseSync } from "node:sqlite";
import { BadInputError, MissingError } from "../core/errors.js";
import type { Row, SqlPort, SqlValue } from "../ports/sqlPort.js";

export class SqliteSql implements SqlPort {
  readonly #path: string;
  #database: DatabaseSync | undefined;

  constructor(path: string) {
    this.#path = path;
  }

  #open(): DatabaseSync {
    try {
      this.#database ??= new DatabaseSync(this.#path);
    } catch {
      throw new MissingError("error.database_unreachable", { path: this.#path });
    }
    return this.#database;
  }

  #run<T>(statement: (database: DatabaseSync) => T): T {
    const database = this.#open();
    try {
      return statement(database);
    } catch (error: unknown) {
      throw new BadInputError("error.sql_failed", { reason: (error as Error).message });
    }
  }

  execute(sql: string, params: readonly SqlValue[]): number {
    return this.#run((database) => Number(database.prepare(sql).run(...params).changes));
  }

  query(sql: string, params: readonly SqlValue[]): Row[] {
    return this.#run((database) => database.prepare(sql).all(...params).map((row) => ({ ...row })));
  }
}
