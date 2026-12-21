import { beforeEach, describe, expect, it, vi } from "vitest";

interface FakeCall {
  readonly method: string;
  readonly args: unknown[];
}

const mongoMock = vi.hoisted(() => {
  const state = {
    constructorArgs: [] as unknown[],
    calls: [] as FakeCall[],
    connectError: undefined as unknown,
    createIndexError: undefined as unknown,
    findOneError: undefined as unknown,
    replacement: undefined as Record<string, unknown> | undefined,
    document: undefined as Record<string, unknown> | null | undefined,
    documents: [] as Record<string, unknown>[],
    dropError: undefined as unknown,
  };
  class FakeCollection {
    async createIndex(spec: unknown): Promise<string> {
      state.calls.push({ method: "createIndex", args: [spec] });
      if (state.createIndexError !== undefined) {
        throw state.createIndexError;
      }
      return "createdAt_1";
    }
    async replaceOne(filter: unknown, replacement: unknown, options: unknown): Promise<unknown> {
      state.calls.push({ method: "replaceOne", args: [filter, replacement, options] });
      state.replacement = replacement as Record<string, unknown>;
      return { acknowledged: true };
    }
    async findOne(filter: unknown): Promise<unknown> {
      state.calls.push({ method: "findOne", args: [filter] });
      if (state.findOneError !== undefined) {
        throw state.findOneError;
      }
      return state.document === undefined ? null : state.document;
    }
    find(): unknown {
      state.calls.push({ method: "find", args: [] });
      const cursor = {
        sort: (spec: unknown) => {
          state.calls.push({ method: "sort", args: [spec] });
          return {
            toArray: async () => {
              state.calls.push({ method: "toArray", args: [] });
              return state.documents;
            },
          };
        },
      };
      return cursor;
    }
  }
  class FakeDb {
    collection(name: string): FakeCollection {
      state.calls.push({ method: "collection", args: [name] });
      return new FakeCollection();
    }
  }
  class MongoClient {
    constructor(url: unknown, options: unknown) {
      state.constructorArgs = [url, options];
      state.calls.push({ method: "constructor", args: [url, options] });
    }
    async connect(): Promise<void> {
      state.calls.push({ method: "connect", args: [] });
      if (state.connectError !== undefined) {
        throw state.connectError;
      }
    }
    db(name: string): FakeDb {
      state.calls.push({ method: "db", args: [name] });
      return new FakeDb();
    }
    async close(): Promise<void> {
      state.calls.push({ method: "close", args: [] });
    }
  }
  return { state, MongoClient };
});

vi.mock("mongodb", () => ({ MongoClient: mongoMock.MongoClient }));

const { MongoPersistence } = await import("../../../src/persistence/mongoPersistence.js");
import type { GreetingRecord } from "../../../src/ports/persistencePort.js";

const record: GreetingRecord = {
  id: "g-1",
  name: "Ada",
  locale: "en",
  message: "Hello, Ada!",
  createdAt: "2026-01-02T03:04:05.000Z",
};

function adapter(): InstanceType<typeof MongoPersistence> {
  return new MongoPersistence("mongodb://example.invalid:27017", "appdb");
}

beforeEach(() => {
  const { state } = mongoMock;
  state.constructorArgs = [];
  state.calls = [];
  state.connectError = undefined;
  state.createIndexError = undefined;
  state.findOneError = undefined;
  state.replacement = undefined;
  state.document = undefined;
  state.documents = [];
});

describe("UC-TS-PERSIST-01 MongoPersistence with the official driver contract", () => {
  it("connects with a 2 s server-selection timeout, creates the createdAt index and maps documents", async () => {
    const persistence = adapter();
    await persistence.save(record);
    expect(mongoMock.state.constructorArgs).toEqual([
      "mongodb://example.invalid:27017",
      { serverSelectionTimeoutMS: 2000 },
    ]);
    expect(mongoMock.state.calls).toContainEqual({
      method: "collection",
      args: ["greetings"],
    });
    expect(mongoMock.state.calls).toContainEqual({
      method: "createIndex",
      args: [{ createdAt: 1 }],
    });
    expect(mongoMock.state.calls).toContainEqual({
      method: "replaceOne",
      args: [
        { _id: "g-1" },
        {
          _id: "g-1",
          name: "Ada",
          locale: "en",
          message: "Hello, Ada!",
          createdAt: "2026-01-02T03:04:05.000Z",
        },
        { upsert: true },
      ],
    });

    mongoMock.state.document = {
      _id: "g-1",
      name: "Ada",
      locale: "en",
      message: "Hello, Ada!",
      createdAt: "2026-01-02T03:04:05.000Z",
    };
    expect(await persistence.findById("g-1")).toEqual(record);
    expect(mongoMock.state.calls).toContainEqual({ method: "findOne", args: [{ _id: "g-1" }] });

    mongoMock.state.document = null;
    expect(await persistence.findById("missing")).toBeUndefined();
  });

  it("lists sorted by _id and reuses one connection until closed", async () => {
    const persistence = adapter();
    mongoMock.state.documents = [
      { _id: "a", name: "A", locale: "en", message: "A", createdAt: "t1" },
      { _id: "b", name: "B", locale: "en", message: "B", createdAt: "t2" },
    ];
    expect(await persistence.list()).toEqual([
      { id: "a", name: "A", locale: "en", message: "A", createdAt: "t1" },
      { id: "b", name: "B", locale: "en", message: "B", createdAt: "t2" },
    ]);
    expect(mongoMock.state.calls).toContainEqual({ method: "sort", args: [{ _id: 1 }] });
    await persistence.findById("absent");
    expect(mongoMock.state.calls.filter((call) => call.method === "connect")).toHaveLength(1);

    await persistence.close();
    await persistence.close();
    expect(mongoMock.state.calls.filter((call) => call.method === "close")).toHaveLength(1);
  });

  it("close before first use is a no-op and concurrent callers share one connection", async () => {
    const persistence = adapter();
    await persistence.close();
    await Promise.all([persistence.save(record), persistence.list()]);
    expect(mongoMock.state.calls.filter((call) => call.method === "connect")).toHaveLength(1);
    await persistence.close();
  });
});

describe("UC-TS-PERSIST-N1 MongoPersistence failures", () => {
  it("connection failure closes the client and becomes exit 3 persistence_failed; a retry reconnects", async () => {
    const persistence = adapter();
    mongoMock.state.connectError = new Error("server selection failed");
    await expect(persistence.findById("x")).rejects.toMatchObject({
      exitCode: 3,
      key: "error.persistence_failed",
      vars: { reason: "Error" },
    });
    expect(mongoMock.state.calls.filter((call) => call.method === "close").length).toBeGreaterThanOrEqual(1);
    mongoMock.state.connectError = undefined;
    await persistence.save(record);
    expect(mongoMock.state.calls.filter((call) => call.method === "connect")).toHaveLength(2);
    await persistence.close();
  });

  it("index creation failure wraps as exit 3 and operation failures become exit 3 persistence_failed", async () => {
    const persistence = adapter();
    mongoMock.state.createIndexError = "not an error";
    await expect(persistence.findById("x")).rejects.toMatchObject({
      exitCode: 3,
      key: "error.persistence_failed",
      vars: { reason: "unknown" },
    });
    mongoMock.state.createIndexError = undefined;
    mongoMock.state.findOneError = new Error("operation failed");
    await expect(persistence.findById("x")).rejects.toMatchObject({
      exitCode: 3,
      key: "error.persistence_failed",
      vars: { reason: "Error" },
    });
    await persistence.close();
  });

  it("operation failures in list/save become exit 3 persistence_failed", async () => {
    const persistence = adapter();
    mongoMock.state.documents = null as never;
    await expect(persistence.list()).rejects.toMatchObject({ exitCode: 3, key: "error.persistence_failed" });
    await persistence.close();
  });
});
