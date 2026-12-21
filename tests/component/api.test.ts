/**
 * Component tier: the HTTP API adapter over the greeting use cases with
 * in-memory fakes at the persistence port (no network, no database).
 */

import { describe, expect, it } from "vitest";
import { NodeHttpApi } from "../../src/adapters/nodeHttpApi.js";
import { MemoryLocale } from "../../src/adapters/memoryLocale.js";
import { GreetingService } from "../../src/application/greetingService.js";
import { MissingError } from "../../src/core/errors.js";
import { EN_MESSAGES, ES_MESSAGES } from "../../src/core/messages.js";
import { MemoryPersistence } from "../../src/persistence/memoryPersistence.js";
import type { PersistencePort } from "../../src/ports/persistencePort.js";

const locale = new MemoryLocale({ en: EN_MESSAGES, es: ES_MESSAGES });

function api(persistence: PersistencePort = new MemoryPersistence()): NodeHttpApi {
  const service = new GreetingService({
    persistence,
    locale,
    ids: { newId: () => "g-1" },
    clock: { nowSeconds: () => 1_000 },
    languages: [],
  });
  return new NodeHttpApi(service, locale, []);
}

const parse = (body: string): unknown => JSON.parse(body) as unknown;

describe("UC-TS-API-01 greetings HTTP API with fake persistence (component)", () => {
  it("POST /api/greetings creates, GET /api/greetings/{id} reads and GET /api/greetings lists", async () => {
    const server = api();
    const created = await server.handle({
      method: "POST",
      path: "/api/greetings",
      body: JSON.stringify({ name: "Ada" }),
    });
    expect(created.status).toBe(201);
    expect(created.headers["location"]).toBe("/api/greetings/g-1");
    expect(parse(created.body)).toEqual({
      id: "g-1",
      name: "Ada",
      locale: "en",
      message: "Hello, Ada!",
      createdAt: "1970-01-01T00:16:40.000Z",
    });

    expect(await server.handle({ method: "GET", path: "/api/greetings/g-1" })).toEqual({
      status: 200,
      headers: { "content-type": "application/json; charset=utf-8" },
      body: created.body,
    });

    const listed = await server.handle({ method: "GET", path: "/api/greetings" });
    expect(listed.status).toBe(200);
    expect(parse(listed.body)).toEqual({ greetings: [parse(created.body)] });
  });

  it("honours an explicit lang and the es message bundle", async () => {
    const response = await api().handle({
      method: "POST",
      path: "/api/greetings",
      body: JSON.stringify({ name: "Ada", lang: "es" }),
    });
    expect(response.status).toBe(201);
    expect(parse(response.body)).toMatchObject({ locale: "es", message: "¡Hola, Ada!" });
  });
});

describe("UC-TS-API-N1 greetings HTTP API negative cases with fake persistence (component)", () => {
  it("invalid JSON, invalid field, blank name, missing id and bad id map to contract errors", async () => {
    const server = api();
    const cases: [string, number, string, string][] = [
      ["{", 400, "error.json_malformed", "malformed JSON body"],
      [JSON.stringify({ name: 7 }), 400, "error.greeting_invalid", "invalid greeting field name"],
      [JSON.stringify({ name: "  " }), 400, "error.name_blank", "name must not be empty or blank"],
    ];
    for (const [body, status, code, message] of cases) {
      const response = await server.handle({ method: "POST", path: "/api/greetings", body });
      expect(response.status).toBe(status);
      expect(parse(response.body)).toEqual({ error: { code, message } });
    }
    const missing = await server.handle({ method: "GET", path: "/api/greetings/absent" });
    expect(missing.status).toBe(404);
    expect(parse(missing.body)).toEqual({
      error: { code: "error.greeting_missing", message: "greeting not found: absent" },
    });
    const badId = await server.handle({ method: "GET", path: "/api/greetings/bad%20id" });
    expect(badId.status).toBe(400);
    expect(parse(badId.body)).toEqual({ error: { code: "error.id_invalid", message: "invalid greeting id bad id" } });
  });

  it("maps method, unknown path and persistence failures to explicit statuses", async () => {
    const server = api();
    expect((await server.handle({ method: "PATCH", path: "/api/greetings" })).status).toBe(405);
    const notFound = await server.handle({ method: "GET", path: "/nope" });
    expect(notFound.status).toBe(404);
    expect(parse(notFound.body)).toEqual({ error: { code: "error.not_found", message: "not found: /nope" } });

    const failing: PersistencePort = {
      save: async () => {
        throw new MissingError("error.persistence_failed", { reason: "Error" });
      },
      findById: async () => {
        throw new MissingError("error.persistence_failed", { reason: "Error" });
      },
      list: async () => {
        throw new MissingError("error.persistence_failed", { reason: "Error" });
      },
      close: async () => {},
    };
    const broken = api(failing);
    const save = await broken.handle({
      method: "POST",
      path: "/api/greetings",
      body: JSON.stringify({ name: "Ada" }),
    });
    expect(save.status).toBe(503);
    expect(parse(save.body)).toEqual({
      error: { code: "error.persistence_failed", message: "persistence error: Error" },
    });
    expect((await broken.handle({ method: "GET", path: "/api/greetings/x" })).status).toBe(503);
    expect((await broken.handle({ method: "GET", path: "/api/greetings" })).status).toBe(503);

    const unexpected: PersistencePort = {
      save: async () => {
        throw new Error("boom");
      },
      findById: async () => undefined,
      list: async () => [],
      close: async () => {},
    };
    const crash = await api(unexpected).handle({
      method: "POST",
      path: "/api/greetings",
      body: JSON.stringify({ name: "Ada" }),
    });
    expect(crash.status).toBe(500);
    expect(parse(crash.body)).toEqual({ error: { code: "error.internal", message: "internal error" } });
  });
});
