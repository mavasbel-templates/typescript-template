/**
 * E2E: real composition root with the Drizzle adapter on a SQLite file and
 * its migrations, the greeting CLI and the Node HTTP API, plus negative paths
 * for configuration and migrations. Mongo configuration failure is checked
 * without a server; the Mongo adapter itself runs in the live tier.
 */

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { join } from "node:path";
import { MongoClient } from "mongodb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryLocale } from "../../src/adapters/memoryLocale.js";
import { NodeHttpApi } from "../../src/adapters/nodeHttpApi.js";
import { compose, startApi, type Env } from "../../src/composition.js";
import { DeniedError } from "../../src/core/errors.js";
import { EN_MESSAGES } from "../../src/core/messages.js";
import { failureReason } from "../../src/persistence/greetingMapper.js";
import type { GreetingUseCasesPort } from "../../src/ports/greetingUseCasesPort.js";
import { cli, useWorkspace, write } from "./helpers.js";

const MONGO_URL = process.env["MONGO_TEST_URL"];
if (MONGO_URL === undefined || MONGO_URL === "") {
  throw new Error("MONGO_TEST_URL is required for the e2e tier; run npm run test:e2e (scripts/with-mongo.sh)");
}

const workspace = useWorkspace();
const silent = { out: (): void => {}, err: (): void => {} };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("UC-TS-PERSIST-01 greeting CLI on the default Drizzle backend (e2e)", () => {
  it("creates, reads and lists greetings through SQLite and migrations, surviving a new composition", async () => {
    const created = await cli(["greeting", "create", "--name", "Ada"]);
    expect(created.code).toBe(0);
    expect(created.err).toEqual([]);
    const record = JSON.parse(created.out[0] as string) as Record<string, unknown>;
    expect(record).toMatchObject({ name: "Ada", locale: "en", message: "Hello, Ada!" });
    expect(record["id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(existsSync(join(workspace(), "data/greetings.sqlite"))).toBe(true);

    const id = record["id"] as string;
    expect((await cli(["greeting", "get", id])).out).toEqual(created.out);
    expect((await cli(["greeting", "list"])).out).toEqual([`[${created.out[0] as string}]`]);

    const fresh = compose({}, silent, workspace());
    expect(await fresh.greetings.getGreeting(id)).toEqual(record);
    await fresh.persistence.close();
  });

  it("honours --lang and Accept-Language and PERSISTENCE_DATABASE", async () => {
    const spanish = await cli(["greeting", "create", "--name", "Ada", "--lang", "es"], {
      PERSISTENCE_DATABASE: "data/custom.sqlite",
    });
    expect(JSON.parse(spanish.out[0] as string)).toMatchObject({ locale: "es", message: "¡Hola, Ada!" });
    expect(existsSync(join(workspace(), "data/custom.sqlite"))).toBe(true);
    const service = compose({ PERSISTENCE_BACKEND: "memory" }, silent, workspace());
    const made = await service.greetings.createGreeting({ name: "Ada" });
    const second = await service.greetings.createGreeting({ name: "Bea" });
    expect(await service.greetings.getGreeting(made.id)).toEqual(made);
    expect(await service.greetings.listGreetings()).toEqual([made, second].sort((left, right) => left.id.localeCompare(right.id)));
    expect(JSON.parse((await service.api.handle({ method: "GET", path: `/api/greetings/${made.id}` })).body)).toEqual(made);
    expect(service.api).toBe(service.api);
    await service.persistence.close();
    expect(await service.greetings.listGreetings()).toEqual([]);
  });
});

describe("UC-TS-PERSIST-N1 greeting CLI persistence failures (e2e)", () => {
  it("unknown backend → 2, missing Mongo configuration → 3, unreachable database → 3, missing migrations → 2", async () => {
    expect(await cli(["greeting", "list"], { PERSISTENCE_BACKEND: "sqlite" })).toEqual({
      code: 2,
      out: [],
      err: ["error: invalid configuration PERSISTENCE_BACKEND=sqlite"],
    });
    expect(await cli(["greeting", "list"], { PERSISTENCE_BACKEND: "mongo" })).toEqual({
      code: 3,
      out: [],
      err: ["error: missing configuration: MONGO_URL"],
    });
    expect(await cli(["greeting", "list"], { PERSISTENCE_DATABASE: "missing-dir/db.sqlite" })).toEqual({
      code: 3,
      out: [],
      err: [`error: database unreachable: ${join(workspace(), "missing-dir/db.sqlite")}`],
    });
    expect(await cli(["greeting", "list"], { PERSISTENCE_MIGRATIONS: "no-migrations" })).toEqual({
      code: 2,
      out: [],
      err: ["error: migration failed: Error"],
    });
    expect(await cli(["greeting", "get", "missing"], { PERSISTENCE_BACKEND: "memory" })).toEqual({
      code: 3,
      out: [],
      err: ["error: greeting not found: missing"],
    });
    expect(await cli(["greeting", "create", "--name", " "], { PERSISTENCE_BACKEND: "memory" })).toEqual({
      code: 1,
      out: [],
      err: ["error: name must not be empty or blank"],
    });
    expect((await cli(["greeting", "create"])).err).toEqual(["error: missing required flag --name <value>"]);
    for (const argv of [["greeting", "create", "--name", "Ada", "extra"], ["greeting"], ["greeting", "delete", "x"]]) {
      expect((await cli(argv, { PERSISTENCE_BACKEND: "memory" })).code).toBe(2);
    }
  });

  it("Drizzle retries failed startup, shares one startup, rejects unbound values and closes before use", async () => {
    const unopened = compose({ PERSISTENCE_MIGRATIONS: "no-migrations" }, silent, workspace());
    await unopened.persistence.close();
    await expect(unopened.greetings.listGreetings()).rejects.toMatchObject({ key: "error.migration_failed" });
    await expect(unopened.greetings.listGreetings()).rejects.toMatchObject({ key: "error.migration_failed" });

    const services = compose({}, silent, workspace());
    const [, created] = await Promise.all([services.greetings.listGreetings(), services.greetings.createGreeting({ name: "Ada" })]);
    expect(await services.greetings.getGreeting(created.id)).toEqual(created);
    await expect(
      services.persistence.save({
        ...created,
        name: { bad: true } as unknown as string,
      }),
    ).rejects.toMatchObject({ exitCode: 3, key: "error.persistence_failed" });
    await services.persistence.close();
  });
});

describe("UC-TS-PERSIST-01 Mongo backend through the real composition root (e2e)", () => {
  it("uses Mongo for CLI and API, default and explicit databases, and maps driver failures", async () => {
    const name = `typescript_template_e2e_${randomUUID().replaceAll("-", "")}`;
    try {
      const services = compose({ PERSISTENCE_BACKEND: "mongo", MONGO_URL, MONGO_DB: name }, silent, workspace());
      await services.persistence.close();
      const [, created] = await Promise.all([
        services.greetings.listGreetings(),
        services.greetings.createGreeting({ name: "Ada" }),
      ]);
      expect(await services.greetings.listGreetings()).toEqual([created]);
      expect(await services.greetings.getGreeting(created.id)).toEqual(created);
      await expect(services.greetings.getGreeting("missing")).rejects.toMatchObject({ key: "error.greeting_missing" });
      const viaApi = await services.api.handle({
        method: "POST",
        path: "/api/greetings",
        body: JSON.stringify({ name: "Bea", lang: "es" }),
      });
      expect(viaApi.status).toBe(201);
      expect(JSON.parse(viaApi.body)).toMatchObject({ name: "Bea", locale: "es", message: "¡Hola, Bea!" });
      const circular: Record<string, unknown> = {};
      circular["self"] = circular;
      await expect(
        services.persistence.save({ ...created, name: circular as unknown as string }),
      ).rejects.toMatchObject({ exitCode: 3, key: "error.persistence_failed" });
      await services.persistence.close();

      const defaults = compose({ PERSISTENCE_BACKEND: "mongo", MONGO_URL }, silent, workspace());
      expect(await defaults.greetings.listGreetings()).toEqual([]);
      await defaults.persistence.close();

      const unreachable = compose(
        { PERSISTENCE_BACKEND: "mongo", MONGO_URL: "mongodb://127.0.0.1:1/?directConnection=true" },
        silent,
        workspace(),
      );
      await expect(unreachable.greetings.listGreetings()).rejects.toMatchObject({
        exitCode: 3,
        key: "error.persistence_failed",
      });
      await expect(unreachable.greetings.listGreetings()).rejects.toMatchObject({
        exitCode: 3,
        key: "error.persistence_failed",
      });
      const unavailable = await unreachable.api.handle({ method: "GET", path: "/api/greetings" });
      expect(unavailable.status).toBe(503);
      expect(JSON.parse(unavailable.body)).toEqual({
        error: { code: "error.persistence_failed", message: expect.stringMatching(/^persistence error: /) },
      });
      await unreachable.persistence.close();
    } finally {
      const client = new MongoClient(MONGO_URL, { serverSelectionTimeoutMS: 2000 });
      await client.connect();
      try {
        await client.db(name).dropDatabase();
        await client.db("typescript_template").dropDatabase();
      } finally {
        await client.close();
      }
    }
  }, 30_000);
});

describe("UC-TS-API-01 HTTP adapter edge mappings in e2e", () => {
  const failWith = (error: unknown): NodeHttpApi => {
    const useCases: GreetingUseCasesPort = {
      createGreeting: async () => {
        throw error;
      },
      getGreeting: async () => {
        throw error;
      },
      listGreetings: async () => {
        throw error;
      },
    };
    return new NodeHttpApi(useCases, new MemoryLocale({ en: EN_MESSAGES }), []);
  };

  it("maps denied to 403, unexpected errors to 500 and untranslatable errors to their key", async () => {
    const denied = await failWith(new DeniedError("error.token_rejected", { reason: "signature" })).handle({
      method: "GET",
      path: "/api/greetings",
    });
    expect(denied.status).toBe(403);
    expect(JSON.parse(denied.body)).toEqual({
      error: { code: "error.token_rejected", message: "token rejected: signature" },
    });
    const internal = await failWith(new Error("boom")).handle({ method: "GET", path: "/api/greetings" });
    expect(internal.status).toBe(500);
    expect(JSON.parse(internal.body)).toEqual({
      error: { code: "error.internal", message: "internal error" },
    });

    write("loc/en.json", JSON.stringify({ greeting: "Hi {name}" }));
    const broken = compose({ LOCALE_DIR: "loc" }, silent, workspace());
    const missingKey = await broken.api.handle({ method: "GET", path: "/missing" });
    expect(missingKey.status).toBe(404);
    expect(JSON.parse(missingKey.body)).toEqual({
      error: { code: "error.not_found", message: "error.not_found" },
    });
    await broken.persistence.close();
  });

  it("failureReason keeps class names and maps non-errors to unknown", () => {
    expect(failureReason(new TypeError("detail"))).toBe("TypeError");
    expect(failureReason("plain")).toBe("unknown");
  });
});

describe("UC-TS-API-01 HTTP API through the real composition root (e2e)", () => {
  it("handles POST/GET/list through the Drizzle backend and returns contract errors", async () => {
    const services = compose({}, silent, workspace());
    const created = await services.api.handle({
      method: "POST",
      path: "/api/greetings",
      body: JSON.stringify({ name: "Ada" }),
    });
    expect(created.status).toBe(201);
    const record = JSON.parse(created.body) as Record<string, unknown>;
    expect(record).toMatchObject({ name: "Ada", locale: "en", message: "Hello, Ada!" });
    expect(created.headers["location"]).toBe(`/api/greetings/${record["id"] as string}`);
    expect(JSON.parse((await services.api.handle({ method: "GET", path: `/api/greetings/${record["id"] as string}` })).body)).toEqual(record);
    expect(JSON.parse((await services.api.handle({ method: "GET", path: "/api/greetings" })).body)).toEqual({ greetings: [record] });

    const spanish = await services.api.handle({
      method: "POST",
      path: "/api/greetings",
      headers: { "accept-language": "es-MX, en;q=0.5" },
      body: JSON.stringify({ name: "Ada" }),
    });
    expect(JSON.parse(spanish.body)).toMatchObject({ locale: "es", message: "¡Hola, Ada!" });

    const missing = await services.api.handle({ method: "GET", path: "/api/greetings/absent" });
    expect(missing.status).toBe(404);
    expect(JSON.parse(missing.body)).toEqual({
      error: { code: "error.greeting_missing", message: "greeting not found: absent" },
    });
    const invalid = await services.api.handle({ method: "POST", path: "/api/greetings", body: "{}" });
    expect(invalid.status).toBe(400);
    const noBody = await services.api.handle({ method: "POST", path: "/api/greetings" });
    expect(noBody.status).toBe(400);
    expect(JSON.parse(noBody.body)).toEqual({
      error: { code: "error.json_malformed", message: "malformed JSON body" },
    });
    const badLang = await services.api.handle({
      method: "POST",
      path: "/api/greetings",
      body: JSON.stringify({ name: "Ada", lang: 1 }),
    });
    expect(badLang.status).toBe(400);
    expect(JSON.parse(badLang.body)).toEqual({
      error: { code: "error.greeting_invalid", message: "invalid greeting field lang" },
    });
    const badId = await services.api.handle({ method: "GET", path: "/api/greetings/bad%20id" });
    expect(badId.status).toBe(400);
    expect(JSON.parse(badId.body)).toEqual({
      error: { code: "error.id_invalid", message: "invalid greeting id bad id" },
    });
    const badEncoding = await services.api.handle({ method: "GET", path: "/api/greetings/%E0%A4%A" });
    expect(badEncoding.status).toBe(400);
    expect(JSON.parse(badEncoding.body)).toEqual({
      error: { code: "error.id_invalid", message: "invalid greeting id %E0%A4%A" },
    });
    const notFound = await services.api.handle({ method: "GET", path: "/missing" });
    expect(notFound.status).toBe(404);
    const method = await services.api.handle({ method: "PUT", path: "/api/greetings" });
    expect(method.status).toBe(405);
    const itemMethod = await services.api.handle({ method: "DELETE", path: `/api/greetings/${record["id"] as string}` });
    expect(itemMethod.status).toBe(405);
    await services.persistence.close();
  });

  it("serves real HTTP requests from startApi and closes cleanly", async () => {
    const out: string[] = [];
    const handle = await startApi(["--port", "0"], {}, { out: (line) => out.push(line), err: () => {} }, workspace());
    try {
      expect(out).toEqual([`listening on http://127.0.0.1:${handle.port}`]);
      const created = await fetch(`http://127.0.0.1:${handle.port}/api/greetings`, {
        method: "POST",
        headers: { "content-type": "application/json", "accept-language": "es" },
        body: JSON.stringify({ name: "Ada" }),
      });
      expect(created.status).toBe(201);
      const record = (await created.json()) as Record<string, unknown>;
      expect(record).toMatchObject({ name: "Ada", locale: "es", message: "¡Hola, Ada!" });
      const found = await fetch(`http://127.0.0.1:${handle.port}/api/greetings/${record["id"] as string}`);
      expect(found.status).toBe(200);
      expect(await found.json()).toEqual(record);
      const bad = await fetch(`http://127.0.0.1:${handle.port}/api/greetings`, { method: "POST", body: "{" });
      expect(bad.status).toBe(400);
      const plain = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const call = httpRequest(
          { host: "127.0.0.1", port: handle.port, path: "/api/greetings", method: "GET" },
          (response) => {
            let body = "";
            response.on("data", (chunk: Buffer) => (body += chunk.toString()));
            response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
          },
        );
        call.on("error", reject);
        call.end();
      });
      expect(plain.status).toBe(200);
      expect(JSON.parse(plain.body)).toMatchObject({ greetings: [{ name: "Ada" }] });
    } finally {
      await handle.close();
    }
    await expect(handle.close()).rejects.toBeDefined();
  });

  it("reads API_PORT, prefers --port and rejects invalid ports with exit 2", async () => {
    const handle = await startApi([], { API_PORT: "0", PERSISTENCE_BACKEND: "memory" }, silent, workspace());
    const port = handle.port;
    expect(port).toBeGreaterThan(0);
    await handle.close();
    const defaultPort = await startApi([], { PERSISTENCE_BACKEND: "memory" }, silent, workspace());
    expect(defaultPort.port).toBe(8080);
    await defaultPort.close();
    for (const [argv, env] of [
      [["--port", "abc"], {}],
      [["--port"], {}],
      [["--port", "65536"], {}],
      [[], { API_PORT: "70000" }],
      [[], { API_PORT: "" }],
    ] as [string[], Env][]) {
      await expect(startApi(argv, env, silent, workspace())).rejects.toMatchObject({
        exitCode: 2,
        key: "error.config_invalid",
      });
    }
  });

  it("startApi defaults to process.argv, process.env and console output", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const savedArgv = process.argv;
    const savedBackend = process.env["PERSISTENCE_BACKEND"];
    process.argv = ["node", "server", "--port", "0"];
    process.env["PERSISTENCE_BACKEND"] = "memory";
    try {
      const handle = await startApi();
      expect(log).toHaveBeenCalledWith(`listening on http://127.0.0.1:${handle.port}`);
      await handle.close();
    } finally {
      process.argv = savedArgv;
      if (savedBackend === undefined) {
        delete process.env["PERSISTENCE_BACKEND"];
      } else {
        process.env["PERSISTENCE_BACKEND"] = savedBackend;
      }
    }
  });

  it("server.ts entry starts the API from process arguments", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const savedArgv = process.argv;
    const savedBackend = process.env["PERSISTENCE_BACKEND"];
    process.argv = ["node", "server", "--port", "0"];
    process.env["PERSISTENCE_BACKEND"] = "memory";
    try {
      const entry = await import("../../src/server.js");
      expect(log).toHaveBeenCalledWith(`listening on http://127.0.0.1:${entry.handle.port}`);
      await entry.handle.close();
    } finally {
      process.argv = savedArgv;
      if (savedBackend === undefined) {
        delete process.env["PERSISTENCE_BACKEND"];
      } else {
        process.env["PERSISTENCE_BACKEND"] = savedBackend;
      }
    }
  });
});

describe("UC-TS-PERSIST-01 Prisma and TypeORM recipe adapters (e2e)", () => {
  it("pass the shared contract with injected fakes and map failures", async () => {
    const rows = new Map<string, {
      readonly id: string;
      readonly name: string;
      readonly locale: string;
      readonly message: string;
      readonly createdAt: string;
    }>();
    const { PrismaPersistence } = await import("../../src/persistence/prismaRecipe.js");
    const prisma = new PrismaPersistence({
      findUnique: async ({ where }) => rows.get(where.id) ?? null,
      findMany: async ({ orderBy }) => [...rows.values()].sort((left, right) => (orderBy.id === "asc" ? 1 : -1) * left.id.localeCompare(right.id)),
      upsert: async ({ where, create, update }) => {
        const row = rows.has(where.id) ? { id: where.id, ...update } : create;
        rows.set(where.id, row);
        return row;
      },
    });
    const sample = { id: "a", name: "Ada", locale: "en", message: "Hello, Ada!", createdAt: "t" };
    await prisma.save(sample);
    expect(await prisma.findById("a")).toEqual(sample);
    expect(await prisma.findById("missing")).toBeUndefined();
    expect(await prisma.list()).toEqual([sample]);
    await prisma.save({ ...sample, name: "Ada L." });
    expect(await prisma.findById("a")).toEqual({ ...sample, name: "Ada L." });
    await prisma.close();

    const failingPrisma = new PrismaPersistence({
      findUnique: async () => {
        throw new Error("prisma down");
      },
      findMany: async () => {
        throw new Error("prisma down");
      },
      upsert: async () => {
        throw new Error("prisma down");
      },
    });
    await expect(failingPrisma.save(sample)).rejects.toMatchObject({ key: "error.persistence_failed" });
    await expect(failingPrisma.findById("a")).rejects.toMatchObject({ key: "error.persistence_failed" });
    await expect(failingPrisma.list()).rejects.toMatchObject({ key: "error.persistence_failed" });

    const entities = new Map<string, typeof sample>();
    const { TypeOrmPersistence } = await import("../../src/persistence/typeormRecipe.js");
    const typeorm = new TypeOrmPersistence({
      save: async (entity) => {
        entities.set(entity.id, entity);
        return entity;
      },
      findOneBy: async ({ id }) => entities.get(id) ?? null,
      find: async ({ order }) => [...entities.values()].sort((left, right) => (order.id === "ASC" ? 1 : -1) * left.id.localeCompare(right.id)),
    });
    await typeorm.save(sample);
    expect(await typeorm.findById("a")).toEqual(sample);
    expect(await typeorm.findById("missing")).toBeUndefined();
    expect(await typeorm.list()).toEqual([sample]);
    await typeorm.save({ ...sample, name: "Ada L." });
    expect(await typeorm.findById("a")).toEqual({ ...sample, name: "Ada L." });
    await typeorm.close();

    const failingTypeOrm = new TypeOrmPersistence({
      save: async () => {
        throw new Error("typeorm down");
      },
      findOneBy: async () => {
        throw new Error("typeorm down");
      },
      find: async () => {
        throw new Error("typeorm down");
      },
    });
    await expect(failingTypeOrm.save(sample)).rejects.toMatchObject({ key: "error.persistence_failed" });
    await expect(failingTypeOrm.findById("a")).rejects.toMatchObject({ key: "error.persistence_failed" });
    await expect(failingTypeOrm.list()).rejects.toMatchObject({ key: "error.persistence_failed" });
  });
});
