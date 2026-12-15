/** SqlPort (Postgres-shape): parameterised statements only. */

export type SqlValue = string | number | null;
export type Row = Readonly<Record<string, unknown>>;

export interface SqlPort {
  /** Returns the number of changed rows. */
  execute(sql: string, params: readonly SqlValue[]): number;
  query(sql: string, params: readonly SqlValue[]): Row[];
}
