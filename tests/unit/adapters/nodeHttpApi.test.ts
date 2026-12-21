import { beforeEach, describe, expect, it, vi } from "vitest";

const httpMock = vi.hoisted(() => ({
  handler: undefined as ((request: unknown, response: unknown) => void) | undefined,
  server: undefined as
    | {
        error: ((error: Error) => void) | undefined;
        listening: (() => void) | undefined;
        closeCallback: ((error?: Error) => void) | undefined;
        closed: boolean;
        listenPort: number | undefined;
        listenHost: string | undefined;
        port: number;
      }
    | undefined,
}));

vi.mock("node:http", () => ({
  createServer: (handler: (request: unknown, response: unknown) => void) => {
    httpMock.handler = handler;
    const server = {
      error: undefined as ((error: Error) => void) | undefined,
      listening: undefined as (() => void) | undefined,
      closeCallback: undefined as ((error?: Error) => void) | undefined,
      closed: false,
      listenPort: undefined as number | undefined,
      listenHost: undefined as string | undefined,
      port: 4321,
      once(event: string, callback: (error: Error) => void) {
        if (event === "error") {
          server.error = callback;
        }
        return server;
      },
      listen(port: number, host: string, callback: () => void) {
        server.listenPort = port;
        server.listenHost = host;
        server.listening = callback;
      },
      address() {
        return { port: server.port };
      },
      close(callback: (error?: Error) => void) {
        server.closed = true;
        server.closeCallback = callback;
      },
    };
    httpMock.server = server;
    return server;
  },
}));

const { NodeHttpApi } = await import("../../../src/adapters/nodeHttpApi.js");
const { MemoryLocale } = await import("../../../src/adapters/memoryLocale.js");
const { BadInputError, DeniedError, MissingError } = await import("../../../src/core/errors.js");
const { GreetingService } = await import("../../../src/application/greetingService.js");
const { MemoryPersistence } = await import("../../../src/persistence/memoryPersistence.js");

const locale = new MemoryLocale({
  en: {
    greeting: "Hello, {name}!",
    "error.greeting_missing": "greeting not found: {id}",
    "error.name_blank": "name must not be empty or blank",
    "error.not_found": "not found: {path}",
    "error.method_not_allowed": "method not allowed: {method}",
    "error.id_invalid": "invalid greeting id {id}",
    "error.greeting_invalid": "invalid greeting field {field}",
    "error.json_malformed": "malformed JSON body",
    "error.internal": "internal error",
    "error.persistence_failed": "persistence error: {reason}",
    "error.token_rejected": "token rejected: {reason}",
  },
  es: {
    greeting: "¡Hola, {name}!",
    "error.greeting_missing": "saludo no encontrado: {id}",
    "error.not_found": "no encontrado: {path}",
    "error.method_not_allowed": "método no permitido: {method}",
    "error.id_invalid": "id de saludo no válido {id}",
    "error.greeting_invalid": "campo de saludo no válido {field}",
    "error.json_malformed": "cuerpo JSON mal formado",
    "error.internal": "error interno",
    "error.persistence_failed": "error de persistencia: {reason}",
    "error.token_rejected": "token rechazado: {reason}",
  },
});

const record = {
  id: "g-1",
  name: "Ada",
  locale: "en",
  message: "Hello, Ada!",
  createdAt: "1970-01-01T00:16:40.000Z",
};

function service(languages: readonly string[] = []): InstanceType<typeof GreetingService> {
  return new GreetingService({
    persistence: new MemoryPersistence(),
    locale,
    ids: { newId: () => "g-1" },
    clock: { nowSeconds: () => 1_000 },
    languages,
  });
}

function parse(response: { body: string }): unknown {
  return JSON.parse(response.body) as unknown;
}

beforeEach(() => {
  httpMock.handler = undefined;
  httpMock.server = undefined;
});

describe("UC-TS-API-01 NodeHttpApi routes through the use-case boundary", () => {
  it("creates a greeting, finds it, lists it and sets the Location header", async () => {
    const api = new NodeHttpApi(service(), locale, []);
    const created = await api.handle({
      method: "POST",
      path: "/api/greetings",
      body: JSON.stringify({ name: "Ada" }),
    });
    expect(created.status).toBe(201);
    expect(created.headers).toEqual({
      "content-type": "application/json; charset=utf-8",
      location: "/api/greetings/g-1",
    });
    expect(parse(created)).toEqual(record);

    const found = await api.handle({ method: "GET", path: "/api/greetings/g-1" });
    expect(found.status).toBe(200);
    expect(parse(found)).toEqual(record);

    const listed = await api.handle({ method: "GET", path: "/api/greetings?limit=1" });
    expect(listed.status).toBe(200);
    expect(parse(listed)).toEqual({ greetings: [record] });
  });

  it("localizes from Accept-Language, lets it override configured languages and falls back to configured languages", async () => {
    const configured = new NodeHttpApi(service(["es"]), locale, ["es"]);
    expect(parse(await configured.handle({
      method: "POST",
      path: "/api/greetings",
      body: JSON.stringify({ name: "Ada" }),
    }))).toMatchObject({ locale: "es", message: "¡Hola, Ada!" });
    expect(parse(await configured.handle({ method: "GET", path: "/api/greetings/absent" }))).toEqual({
      error: { code: "error.greeting_missing", message: "saludo no encontrado: absent" },
    });

    const headerWins = new NodeHttpApi(service(), locale, ["en"]);
    expect(parse(await headerWins.handle({
      method: "POST",
      path: "/api/greetings",
      headers: { "accept-language": "es" },
      body: JSON.stringify({ name: "Ada" }),
    }))).toMatchObject({ locale: "es", message: "¡Hola, Ada!" });
    expect(parse(await headerWins.handle({
      method: "GET",
      path: "/api/greetings/absent",
      headers: { "accept-language": "fr-FR, es-MX;q=0.9, " },
    }))).toEqual({ error: { code: "error.greeting_missing", message: "saludo no encontrado: absent" } });
    expect(parse(await headerWins.handle({
      method: "GET",
      path: "/api/greetings/absent",
      headers: { "accept-language": " , " },
    }))).toEqual({ error: { code: "error.greeting_missing", message: "greeting not found: absent" } });

    const noLanguages = new NodeHttpApi(service(), locale, []);
    expect(parse(await noLanguages.handle({
      method: "POST",
      path: "/api/greetings",
      headers: { "accept-language": "es" },
      body: JSON.stringify({ name: "Ada" }),
    }))).toMatchObject({ locale: "es", message: "¡Hola, Ada!" });
    expect(parse(await noLanguages.handle({
      method: "GET",
      path: "/api/greetings/absent",
      headers: { "accept-language": "" },
    }))).toEqual({ error: { code: "error.greeting_missing", message: "greeting not found: absent" } });
    expect(parse(await noLanguages.handle({
      method: "GET",
      path: "/api/greetings/absent",
      headers: { "accept-language": "," },
    }))).toEqual({ error: { code: "error.greeting_missing", message: "greeting not found: absent" } });
  });

  it("explicit body lang wins over Accept-Language, including an empty lang", async () => {
    const api = new NodeHttpApi(service(), locale, ["es"]);
    const explicit = await api.handle({
      method: "POST",
      path: "/api/greetings",
      headers: { "accept-language": "es" },
      body: JSON.stringify({ name: "Ada", lang: "en" }),
    });
    expect(parse(explicit)).toMatchObject({ locale: "en", message: "Hello, Ada!" });
    const empty = await api.handle({
      method: "POST",
      path: "/api/greetings",
      headers: { "accept-language": "es" },
      body: JSON.stringify({ name: "Ada", lang: "" }),
    });
    expect(parse(empty)).toMatchObject({ locale: "en", message: "Hello, Ada!" });
  });

  it("reports an unknown path in the configured language and a translation failure as the bare key", async () => {
    const api = new NodeHttpApi(service(), locale, ["es"]);
    const missing = await api.handle({ method: "GET", path: "/other" });
    expect(missing.status).toBe(404);
    expect(parse(missing)).toEqual({ error: { code: "error.not_found", message: "no encontrado: /other" } });

    const broken = new NodeHttpApi(service(), {
      translate: () => {
        throw new Error("broken bundle");
      },
      negotiate: () => "en",
    }, []);
    const fallback = await broken.handle({ method: "GET", path: "/other" });
    expect(parse(fallback)).toEqual({ error: { code: "error.not_found", message: "error.not_found" } });
  });
});

describe("UC-TS-API-N1 NodeHttpApi validation and error mapping", () => {
  it("rejects malformed bodies, bad fields and bad ids with 400 contract errors", async () => {
    const api = new NodeHttpApi(service(), locale, []);
    const malformed = [
      { body: "", message: "malformed JSON body", code: "error.json_malformed" },
      { body: "{", message: "malformed JSON body", code: "error.json_malformed" },
      { body: "[]", message: "malformed JSON body", code: "error.json_malformed" },
      { body: "{}", message: "invalid greeting field name", code: "error.greeting_invalid" },
      { body: JSON.stringify({ name: 1 }), message: "invalid greeting field name", code: "error.greeting_invalid" },
      { body: JSON.stringify({ name: "Ada", lang: 1 }), message: "invalid greeting field lang", code: "error.greeting_invalid" },
      { body: JSON.stringify({ name: "  " }), message: "name must not be empty or blank", code: "error.name_blank" },
    ];
    for (const item of malformed) {
      const response = await api.handle({ method: "POST", path: "/api/greetings", body: item.body });
      expect(response.status).toBe(400);
      expect(parse(response)).toEqual({ error: { code: item.code, message: item.message } });
    }

    const noBody = await api.handle({ method: "POST", path: "/api/greetings" });
    expect(noBody.status).toBe(400);
    expect(parse(noBody)).toEqual({ error: { code: "error.json_malformed", message: "malformed JSON body" } });

    const badId = await api.handle({ method: "GET", path: "/api/greetings/bad%20id" });
    expect(badId.status).toBe(400);
    expect(parse(badId)).toEqual({ error: { code: "error.id_invalid", message: "invalid greeting id bad id" } });

    const malformedEncoding = await api.handle({ method: "GET", path: "/api/greetings/%E0%A4%A" });
    expect(malformedEncoding.status).toBe(400);
    expect(parse(malformedEncoding)).toEqual({
      error: { code: "error.id_invalid", message: "invalid greeting id %E0%A4%A" },
    });
  });

  it("maps method and domain errors to 405, 403, 503, 500 and 400", async () => {
    const api = new NodeHttpApi(service(), locale, []);
    const method = await api.handle({ method: "POST", path: "/api/greetings/g-1" });
    expect(method.status).toBe(405);
    expect(parse(method)).toEqual({ error: { code: "error.method_not_allowed", message: "method not allowed: POST" } });

    const collectionMethod = await api.handle({ method: "DELETE", path: "/api/greetings" });
    expect(collectionMethod.status).toBe(405);
    expect(parse(collectionMethod)).toEqual({
      error: { code: "error.method_not_allowed", message: "method not allowed: DELETE" },
    });

    const failing = (error: unknown) => {
      const useCases = {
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
      return new NodeHttpApi(useCases, locale, []);
    };

    expect(parse(await failing(new DeniedError("error.token_rejected", { reason: "signature" })).handle({
      method: "GET",
      path: "/api/greetings",
    }))).toEqual({
      error: { code: "error.token_rejected", message: "token rejected: signature" },
    });
    expect((await failing(new DeniedError("error.token_rejected", { reason: "signature" })).handle({
      method: "GET",
      path: "/api/greetings",
    })).status).toBe(403);

    expect((await failing(new MissingError("error.persistence_failed", { reason: "Error" })).handle({
      method: "GET",
      path: "/api/greetings",
    })).status).toBe(503);

    const unexpected = await failing(new Error("boom")).handle({ method: "GET", path: "/api/greetings" });
    expect(unexpected.status).toBe(500);
    expect(parse(unexpected)).toEqual({ error: { code: "error.internal", message: "internal error" } });

    expect((await failing(new BadInputError("error.greeting_invalid", { field: "name" })).handle({
      method: "POST",
      path: "/api/greetings",
      body: JSON.stringify({ name: "Ada" }),
    })).status).toBe(400);
  });
});

describe("UC-TS-API-01 NodeHttpApi server lifecycle", () => {
  it("listens on loopback, serves real requests through handle and closes cleanly", async () => {
    const api = new NodeHttpApi(service(), locale, []);
    const pending = api.start(0);
    const server = httpMock.server;
    expect(server?.listenHost).toBe("127.0.0.1");
    expect(httpMock.handler).toBeTypeOf("function");
    server?.listening?.();
    const handle = await pending;
    expect(handle.port).toBe(4321);

    const response = {
      status: 0,
      headers: {} as Record<string, string>,
      body: "",
      writeHead(status: number, headers: Record<string, string>) {
        response.status = status;
        response.headers = headers;
      },
      end(body: string) {
        response.body = body;
      },
    };
    const request = {
      method: "POST",
      url: "/api/greetings",
      headers: { "accept-language": "es" },
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(JSON.stringify({ name: "Ada" }));
      },
    };
    httpMock.handler?.(request, response);
    await vi.waitFor(() => expect(response.body).not.toBe(""));
    expect(response.status).toBe(201);
    expect(response.headers).toEqual({
      "content-type": "application/json; charset=utf-8",
      location: "/api/greetings/g-1",
    });
    expect(parse(response)).toMatchObject({ locale: "es", message: "¡Hola, Ada!" });

    const closePromise = handle.close();
    server?.closeCallback?.(undefined);
    await expect(closePromise).resolves.toBeUndefined();
    expect(server?.closed).toBe(true);
  });

  it("serves requests with no Accept-Language header and propagates listen and close errors", async () => {
    const api = new NodeHttpApi(service(["es"]), locale, ["es"]);
    const pending = api.start(0);
    const server = httpMock.server;
    server?.listening?.();
    const handle = await pending;

    const response = {
      status: 0,
      headers: {} as Record<string, string>,
      body: "",
      writeHead(status: number, headers: Record<string, string>) {
        response.status = status;
        response.headers = headers;
      },
      end(body: string) {
        response.body = body;
      },
    };
    const request = {
      method: "POST",
      url: "/api/greetings",
      headers: {},
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(JSON.stringify({ name: "Ada" }));
      },
    };
    httpMock.handler?.(request, response);
    await vi.waitFor(() => expect(response.body).not.toBe(""));
    expect(response.status).toBe(201);
    expect(response.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(response.headers["location"]).toBe("/api/greetings/g-1");
    expect(parse(response)).toMatchObject({ locale: "es", message: "¡Hola, Ada!" });

    const closeError = new Error("close failed");
    const closing = handle.close();
    server?.closeCallback?.(closeError);
    await expect(closing).rejects.toBe(closeError);

    const failingStart = api.start(0);
    const failedServer = httpMock.server;
    const listenError = new Error("EADDRINUSE");
    failedServer?.error?.(listenError);
    await expect(failingStart).rejects.toBe(listenError);
  });
});
