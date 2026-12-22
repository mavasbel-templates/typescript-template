/** Mapping between the abstraction record, Drizzle rows and Mongo documents. */

import type { GreetingRecord } from "@/ports/persistencePort.js";
import type { GreetingRow, NewGreetingRow } from "@/persistence/schema.js";

/** Mongo document shape: the record id is stored as `_id`. */
export interface GreetingDocument {
  readonly _id: string;
  readonly name: string;
  readonly locale: string;
  readonly message: string;
  readonly createdAt: string;
}

export function toGreetingRow(record: GreetingRecord): NewGreetingRow {
  return {
    id: record.id,
    name: record.name,
    locale: record.locale,
    message: record.message,
    createdAt: record.createdAt,
  };
}

export function toGreetingRecord(row: GreetingRow): GreetingRecord {
  return {
    id: row.id,
    name: row.name,
    locale: row.locale,
    message: row.message,
    createdAt: row.createdAt,
  };
}

export function toGreetingDocument(record: GreetingRecord): GreetingDocument {
  return {
    _id: record.id,
    name: record.name,
    locale: record.locale,
    message: record.message,
    createdAt: record.createdAt,
  };
}

export function fromGreetingDocument(document: GreetingDocument): GreetingRecord {
  return {
    id: document._id,
    name: document.name,
    locale: document.locale,
    message: document.message,
    createdAt: document.createdAt,
  };
}

/** Keeps failure variables to an error class name, never raw SQL or connection text. */
export function failureReason(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}
