import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { RandomId } from "../../../src/adapters/randomId.js";
import { MemoryPersistence } from "../../../src/persistence/memoryPersistence.js";
import {
  failureReason,
  fromGreetingDocument,
  toGreetingDocument,
  toGreetingRecord,
  toGreetingRow,
} from "../../../src/persistence/greetingMapper.js";
import { greetings } from "../../../src/persistence/schema.js";
import type { GreetingRecord } from "../../../src/ports/persistencePort.js";

const record: GreetingRecord = {
  id: "g-1",
  name: "Ada",
  locale: "en",
  message: "Hello, Ada!",
  createdAt: "2026-01-02T03:04:05.000Z",
};

describe("UC-TS-PERSIST-01 RandomId", () => {
  it("returns distinct UUID v4 identifiers", () => {
    const ids = new RandomId();
    const first = ids.newId();
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(first).not.toBe(ids.newId());
  });
});

describe("UC-TS-PERSIST-01 Drizzle schema", () => {
  it("binds every column to its snake_case database name with the expected nullability", () => {
    const columns = getTableColumns(greetings);
    expect(Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, column.name]))).toEqual({
      id: "id",
      name: "name",
      locale: "locale",
      message: "message",
      createdAt: "created_at",
    });
    expect(columns.id.primary).toBe(true);
    for (const column of [columns.id, columns.name, columns.locale, columns.message, columns.createdAt]) {
      expect(column.notNull).toBe(true);
    }
  });
});

describe("UC-TS-PERSIST-01 greeting mapping", () => {
  it("maps record ↔ Drizzle row and record ↔ Mongo document", () => {
    expect(toGreetingRow(record)).toEqual({
      id: "g-1",
      name: "Ada",
      locale: "en",
      message: "Hello, Ada!",
      createdAt: "2026-01-02T03:04:05.000Z",
    });
    expect(toGreetingRecord({ ...record })).toEqual(record);
    expect(toGreetingDocument(record)).toEqual({
      _id: "g-1",
      name: "Ada",
      locale: "en",
      message: "Hello, Ada!",
      createdAt: "2026-01-02T03:04:05.000Z",
    });
    expect(fromGreetingDocument({ ...toGreetingDocument(record) })).toEqual(record);
  });

  it("failureReason keeps the error class name only", () => {
    expect(failureReason(new TypeError("secret detail"))).toBe("TypeError");
    expect(failureReason("plain failure")).toBe("unknown");
  });
});

describe("UC-TS-PERSIST-01 MemoryPersistence", () => {
  it("saves, finds, lists sorted by id, copies records and clears on close", async () => {
    const persistence = new MemoryPersistence();
    await persistence.save({ ...record, id: "b" });
    await persistence.save({ ...record, id: "a" });
    expect(await persistence.list()).toEqual([
      { ...record, id: "a" },
      { ...record, id: "b" },
    ]);
    expect(await persistence.findById("a")).toEqual({ ...record, id: "a" });
    await persistence.save({ ...record, id: "a", name: "Ada L." });
    expect(await persistence.findById("a")).toMatchObject({ name: "Ada L." });
    await persistence.close();
    expect(await persistence.list()).toEqual([]);
    expect(await persistence.findById("a")).toBeUndefined();
  });
});
