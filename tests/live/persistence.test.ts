/**
 * Live tier: the Drizzle ORM adapter applies the real SQL migrations to a
 * fresh SQLite file; the Mongo adapter talks to the container started by
 * scripts/mongo-live.sh (npm run test:live). Tests never skip.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { afterAll, describe, expect, it } from "vitest";
import { DrizzlePersistence } from "../../src/persistence/drizzlePersistence.js";
import { MongoPersistence } from "../../src/persistence/mongoPersistence.js";
import { persistenceContract } from "../shared/persistenceContract.js";

const MIGRATIONS = fileURLToPath(new URL("../../drizzle", import.meta.url));
const workspace = mkdtempSync(join(tmpdir(), "ts-live-persistence-"));

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

let counter = 0;
function freshDatabase(): string {
  counter += 1;
  return join(workspace, `db-${counter}.sqlite`);
}

persistenceContract("Drizzle", async () => ({
  adapter: new DrizzlePersistence(freshDatabase(), MIGRATIONS),
  dispose: async () => {},
}));

describe("UC-TS-PERSIST-01 Drizzle adapter migration path (live)", () => {
  it("applies all migrations to an empty database, is idempotent and exposes the schema columns", async () => {
    const path = freshDatabase();
    const first = new DrizzlePersistence(path, MIGRATIONS);
    await first.save({
      id: "g1",
      name: "Ada",
      locale: "en",
      message: "Hello, Ada!",
      createdAt: "2026-01-02T03:04:05.000Z",
    });
    await first.close();

    const second = new DrizzlePersistence(path, MIGRATIONS);
    expect(await second.findById("g1")).toMatchObject({ name: "Ada" });
    await second.close();

    const raw = new DatabaseSync(path);
    try {
      const columns = raw.prepare("select name from pragma_table_info('greetings') order by cid").all();
      expect(columns.map((row) => row["name"])).toEqual(["id", "name", "locale", "message", "created_at"]);
      const applied = raw.prepare("select count(*) as n from __drizzle_migrations").get();
      expect(Number(applied?.["n"])).toBe(1);
    } finally {
      raw.close();
    }
  });
});

describe("UC-TS-PERSIST-N1 Drizzle adapter failures (live)", () => {
  it("unreachable database path → exit 3, missing migrations directory → exit 2", async () => {
    const missingDb = new DrizzlePersistence(join(workspace, "missing-dir", "db.sqlite"), MIGRATIONS);
    await expect(missingDb.save({
      id: "g1",
      name: "Ada",
      locale: "en",
      message: "Hello, Ada!",
      createdAt: "2026-01-02T03:04:05.000Z",
    })).rejects.toMatchObject({ exitCode: 3, key: "error.database_unreachable" });

    const missingMigrations = new DrizzlePersistence(freshDatabase(), join(workspace, "no-migrations"));
    await expect(missingMigrations.findById("x")).rejects.toMatchObject({ exitCode: 2, key: "error.migration_failed" });
    await missingMigrations.close();
  });

  it("a closed adapter reopens lazily and close before use is a no-op", async () => {
    const adapter = new DrizzlePersistence(freshDatabase(), MIGRATIONS);
    await adapter.close();
    await adapter.close();
    await adapter.save({
      id: "g1",
      name: "Ada",
      locale: "en",
      message: "Hello, Ada!",
      createdAt: "2026-01-02T03:04:05.000Z",
    });
    await adapter.close();
    expect(await adapter.findById("g1")).toMatchObject({ id: "g1" });
    await adapter.close();
  });
});

const MONGO_URL = process.env["MONGO_TEST_URL"];
if (MONGO_URL === undefined || MONGO_URL === "") {
  throw new Error("MONGO_TEST_URL is required for the live tier; run npm run test:live (scripts/mongo-live.sh)");
}

function freshDatabaseName(): string {
  return `typescript_template_live_${randomUUID().replaceAll("-", "")}`;
}

persistenceContract("Mongo", async () => {
  const name = freshDatabaseName();
  const adapter = new MongoPersistence(MONGO_URL, name);
  await adapter.list();
  return {
    adapter,
    dispose: async () => {
      await adapter.close();
      const client = new MongoClient(MONGO_URL, { serverSelectionTimeoutMS: 2000 });
      await client.connect();
      try {
        await client.db(name).dropDatabase();
      } finally {
        await client.close();
      }
    },
  };
});

describe("UC-TS-PERSIST-01 Mongo adapter document mapping (live)", () => {
  it("stores _id as the record id and creates the createdAt index", async () => {
    const name = freshDatabaseName();
    const adapter = new MongoPersistence(MONGO_URL, name);
    try {
      await adapter.save({
        id: "doc-1",
        name: "Ada",
        locale: "es",
        message: "¡Hola, Ada!",
        createdAt: "2026-01-02T03:04:05.000Z",
      });
      const client = new MongoClient(MONGO_URL, { serverSelectionTimeoutMS: 2000 });
      await client.connect();
      try {
        const raw = await client.db(name).collection("greetings").findOne({ _id: "doc-1" as never });
        expect(raw).toEqual({
          _id: "doc-1",
          name: "Ada",
          locale: "es",
          message: "¡Hola, Ada!",
          createdAt: "2026-01-02T03:04:05.000Z",
        });
        const indexes = await client.db(name).collection("greetings").indexes();
        expect(indexes.some((index) => index["key"]?.["createdAt"] === 1)).toBe(true);
      } finally {
        await client.db(name).dropDatabase();
        await client.close();
      }
    } finally {
      await adapter.close();
    }
  });
});

describe("UC-TS-PERSIST-N1 Mongo adapter failures (live)", () => {
  it("unreachable server → exit 3 persistence error and close before connect is a no-op", async () => {
    const adapter = new MongoPersistence("mongodb://127.0.0.1:1/?directConnection=true", "unreachable");
    await adapter.close();
    await expect(adapter.findById("x")).rejects.toMatchObject({ exitCode: 3, key: "error.persistence_failed" });
    await adapter.close();
  });
});
