import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const migratorMock = vi.hoisted(() => ({
  failure: undefined as unknown,
  configurations: [] as unknown[],
  queries: [
    "CREATE TABLE `greetings` (`id` text PRIMARY KEY NOT NULL, `name` text NOT NULL, `locale` text NOT NULL, `message` text NOT NULL, `created_at` text NOT NULL);",
  ],
}));

vi.mock("drizzle-orm/sqlite-proxy/migrator", () => ({
  migrate: async (
    _database: unknown,
    callback: (queries: string[]) => Promise<void>,
    config: unknown,
  ): Promise<void> => {
    migratorMock.configurations.push(config);
    if (migratorMock.failure !== undefined) {
      throw migratorMock.failure;
    }
    await callback(migratorMock.queries);
  },
}));

const { DrizzlePersistence } = await import("../../../src/persistence/drizzlePersistence.js");
import type { GreetingRecord } from "../../../src/ports/persistencePort.js";

const record: GreetingRecord = {
  id: "g-1",
  name: "Ada",
  locale: "en",
  message: "Hello, Ada!",
  createdAt: "2026-01-02T03:04:05.000Z",
};

const MIGRATIONS = "/mig";

beforeEach(() => {
  migratorMock.configurations = [];
  migratorMock.failure = undefined;
  migratorMock.queries = [
    "CREATE TABLE `greetings` (`id` text PRIMARY KEY NOT NULL, `name` text NOT NULL, `locale` text NOT NULL, `message` text NOT NULL, `created_at` text NOT NULL);",
  ];
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("UC-TS-PERSIST-01 DrizzlePersistence with in-memory SQLite", () => {
  it("applies migrations once, saves, replaces, finds and lists sorted records", async () => {
    const closeSpy = vi.spyOn(DatabaseSync.prototype, "close");
    const adapter = new DrizzlePersistence(":memory:", MIGRATIONS);
    await adapter.save(record);
    await adapter.save({ ...record, id: "a-1", name: "Bea" });
    expect(migratorMock.configurations).toEqual([{ migrationsFolder: MIGRATIONS }]);
    expect(await adapter.findById("g-1")).toEqual(record);
    expect(await adapter.findById("missing")).toBeUndefined();
    expect(await adapter.list()).toEqual([{ ...record, id: "a-1", name: "Bea" }, record]);
    await adapter.save({ ...record, name: "Ada L." });
    expect(await adapter.findById("g-1")).toMatchObject({ name: "Ada L." });
    await adapter.findById("missing");
    expect(migratorMock.configurations).toHaveLength(1);
    await adapter.close();
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(await adapter.list()).toEqual([]);
    expect(migratorMock.configurations).toHaveLength(2);
    await adapter.close();
    await adapter.close();
  });

  it("concurrent callers share one initialization and reopening works after close", async () => {
    const adapter = new DrizzlePersistence(":memory:", MIGRATIONS);
    await Promise.all([adapter.save(record), adapter.list()]);
    expect(migratorMock.configurations).toHaveLength(1);
    await adapter.close();
    expect(await adapter.list()).toEqual([]);
    await adapter.close();
  });

  it("close before first use is a no-op", async () => {
    const closeSpy = vi.spyOn(DatabaseSync.prototype, "close");
    const adapter = new DrizzlePersistence(":memory:", MIGRATIONS);
    await adapter.close();
    expect(closeSpy).not.toHaveBeenCalled();
    await adapter.findById("missing");
    await adapter.close();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});

describe("UC-TS-PERSIST-N1 DrizzlePersistence failures", () => {
  it("unreachable database → exit 3 database_unreachable", async () => {
    const path = "/nonexistent-dir-for-test/db.sqlite";
    const adapter = new DrizzlePersistence(path, MIGRATIONS);
    await expect(adapter.findById("x")).rejects.toMatchObject({
      exitCode: 3,
      key: "error.database_unreachable",
      vars: { path },
    });
  });

  it("migration failure closes the handle, → exit 2 migration_failed and retries on the next call", async () => {
    const closeSpy = vi.spyOn(DatabaseSync.prototype, "close");
    migratorMock.failure = new Error("broken migration");
    const adapter = new DrizzlePersistence(":memory:", MIGRATIONS);
    await expect(adapter.findById("x")).rejects.toMatchObject({
      exitCode: 2,
      key: "error.migration_failed",
      vars: { reason: "Error" },
    });
    expect(closeSpy).toHaveBeenCalledTimes(1);
    await expect(adapter.findById("x")).rejects.toMatchObject({ exitCode: 2, key: "error.migration_failed" });
    await expect(adapter.save(record)).rejects.toMatchObject({ exitCode: 2, key: "error.migration_failed" });
    expect(migratorMock.configurations).toHaveLength(3);
    expect(closeSpy).toHaveBeenCalledTimes(3);
    await adapter.close();
  });

  it("a failed statement becomes exit 3 persistence_failed with the error class name", async () => {
    const adapter = new DrizzlePersistence(":memory:", MIGRATIONS);
    await expect(
      adapter.save({ ...record, name: { bad: true } as unknown as string }),
    ).rejects.toMatchObject({ exitCode: 3, key: "error.persistence_failed", vars: { reason: "Error" } });
    await adapter.close();
  });
});
