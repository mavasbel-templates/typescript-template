/**
 * Component tier: the CLI inbound adapter with fakes at every port.
 */

import { describe, expect, it } from "vitest";
import { MemoryLocale } from "../../src/adapters/memoryLocale.js";
import { GreetingService } from "../../src/application/greetingService.js";
import { MemoryObjectStore } from "../../src/adapters/memoryObjectStore.js";
import { MemoryStore } from "../../src/adapters/memoryStore.js";
import type { CompletionRequest } from "../../src/core/completion.js";
import { DeniedError, MissingError } from "../../src/core/errors.js";
import { EN_MESSAGES } from "../../src/core/messages.js";
import { Secret } from "../../src/core/secret.js";
import { MemoryPersistence } from "../../src/persistence/memoryPersistence.js";
import { run, type Services } from "../../src/index.js";
import type { SqlValue } from "../../src/ports/sqlPort.js";

const ES = { greeting: "¡Hola, {name}!", "error.key_missing": "falta la clave {key}" };

interface Result {
  code: number;
  out: string[];
  err: string[];
}

function fakes(overrides: Partial<Services> = {}): Services {
  const requests: CompletionRequest[] = [];
  const locale = new MemoryLocale({ en: EN_MESSAGES, es: ES });
  return {
    locale,
    languages: [],
    store: new MemoryStore(),
    secrets: {
      get: (name: string): Secret => {
        if (name === "app/denied#k") {
          throw new DeniedError("error.secret_denied", { path: "app/denied" });
        }
        if (name !== "API_TOKEN") {
          throw new MissingError("error.secret_missing", { name });
        }
        return new Secret("example-token-not-real");
      },
    },
    objects: new MemoryObjectStore(),
    sql: {
      execute: (_sql: string, params: readonly SqlValue[]): number => params.length,
      query: (sql: string, params: readonly SqlValue[]) => [{ sql, params }],
    },
    tokens: {
      verify: (token: string) => {
        if (token !== "good") {
          throw new DeniedError("error.token_rejected", { reason: "signature" });
        }
        return { sub: "u" };
      },
    },
    completion: {
      complete: async (request: CompletionRequest) => {
        requests.push(request);
        if (request.messages[0]?.content !== "hello") {
          throw new MissingError("error.completion_no_match");
        }
        return { text: `reply via ${request.model}`, stopReason: "end_turn", usage: { inputTokens: 1, outputTokens: 1 } };
      },
    },
    greetings: new GreetingService({
      persistence: new MemoryPersistence(),
      locale,
      ids: { newId: () => "g-1" },
      clock: { nowSeconds: () => 1_000 },
      languages: [],
    }),
    model: "example-model",
    ...overrides,
  };
}

async function cli(argv: string[], services: Services = fakes()): Promise<Result> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, services, { out: (line) => out.push(line), err: (line) => err.push(line) });
  return { code, out, err };
}

describe("UC-TS-01 greet (component)", () => {
  it("greets with and without the greet verb", async () => {
    expect(await cli(["--name", "Ada"])).toEqual({ code: 0, out: ["Hello, Ada!"], err: [] });
    expect(await cli(["greet", "--name", "  Ada "])).toEqual({ code: 0, out: ["Hello, Ada!"], err: [] });
  });
});

describe("UC-TS-N1 greet (component)", () => {
  it("blank name → 1, missing flag → 2, no value → 2", async () => {
    expect(await cli(["--name", " "])).toEqual({ code: 1, out: [], err: ["error: name must not be empty or blank"] });
    expect(await cli([])).toEqual({ code: 2, out: [], err: ["error: missing required flag --name <value>"] });
    expect((await cli(["--name"])).code).toBe(2);
  });
});

describe("UC-TS-I18N-01 language selection (component)", () => {
  it("--lang wins over the environment languages, which win over en", async () => {
    expect((await cli(["--name", "Ada", "--lang", "es_MX.UTF-8"])).out).toEqual(["¡Hola, Ada!"]);
    expect((await cli(["--name", "Ada"], fakes({ languages: ["es"] }))).out).toEqual(["¡Hola, Ada!"]);
    expect((await cli(["--lang", "en", "--name", "Ada"], fakes({ languages: ["es"] }))).out).toEqual(["Hello, Ada!"]);
    expect((await cli(["store", "get", "k", "--lang", "es"])).err).toEqual(["error: falta la clave k"]);
  });
});

describe("UC-TS-I18N-N1 missing translations (component)", () => {
  it("a missing translation falls back to en; an untranslatable error prints its key", async () => {
    expect((await cli(["--lang", "es", "--name", " "])).err).toEqual(["error: name must not be empty or blank"]);
    const empty = fakes({ locale: new MemoryLocale({}) });
    expect(await cli(["--name", "Ada"], empty)).toEqual({ code: 3, out: [], err: ["error: error.translation_missing"] });
  });
});

describe("UC-TS-STORE-01 store commands (component)", () => {
  it("put, get, list and delete", async () => {
    const services = fakes();
    expect((await cli(["store", "put", "a/b", "v"], services)).out).toEqual(["stored a/b"]);
    expect((await cli(["store", "get", "a/b"], services)).out).toEqual(["v"]);
    expect((await cli(["store", "list"], services)).out).toEqual(["a/b"]);
    expect((await cli(["store", "list", "z"], services)).out).toEqual([]);
    expect((await cli(["store", "delete", "a/b"], services)).out).toEqual(["deleted a/b"]);
  });
});

describe("UC-TS-STORE-N1 store commands (component)", () => {
  it("invalid key → 2, missing key → 3, bad arity → 2", async () => {
    expect((await cli(["store", "put", "../x", "v"])).code).toBe(2);
    expect(await cli(["store", "get", "k"])).toEqual({ code: 3, out: [], err: ["error: missing key k"] });
    expect((await cli(["store", "delete", "k"])).code).toBe(3);
    for (const argv of [["store"], ["store", "put", "k"], ["store", "get"], ["store", "list", "a", "b"], ["store", "x"]]) {
      expect((await cli(argv)).code).toBe(2);
    }
  });
});

describe("UC-TS-SECRETS-01 secret check (component)", () => {
  it("prints the masked value only", async () => {
    expect(await cli(["secret", "check", "API_TOKEN"])).toEqual({ code: 0, out: ["API_TOKEN=exam****"], err: [] });
  });
});

describe("UC-TS-SECRETS-N1 secret check (component)", () => {
  it("missing → 3, denied → 4, bad arity → 2", async () => {
    expect((await cli(["secret", "check", "NOPE"])).code).toBe(3);
    expect((await cli(["secret", "check", "app/denied#k"])).code).toBe(4);
    for (const argv of [["secret"], ["secret", "check"], ["secret", "show", "API_TOKEN"], ["secret", "check", "a", "b"]]) {
      expect((await cli(argv)).code).toBe(2);
    }
  });
});

describe("UC-TS-OBJ-01 object commands (component)", () => {
  it("put returns the etag; get prints metadata and body", async () => {
    const services = fakes();
    const put = await cli(["object", "put", "bucket", "k", "body", "text/csv"], services);
    expect(put.out[0]).toMatch(/^[0-9a-f]{64}$/);
    expect((await cli(["object", "get", "bucket", "k"], services)).out).toEqual([`text/csv ${put.out[0]}`, "body"]);
    await cli(["object", "put", "bucket", "d", "x"], services);
    expect((await cli(["object", "get", "bucket", "d"], services)).out[0]).toMatch(/^text\/plain /);
  });
});

describe("UC-TS-OBJ-N1 object commands (component)", () => {
  it("invalid bucket → 2, missing → 3, bad arity → 2", async () => {
    expect((await cli(["object", "put", "B", "k", "x"])).code).toBe(2);
    expect((await cli(["object", "get", "bucket", "k"])).code).toBe(3);
    for (const argv of [["object", "put", "bucket", "k"], ["object", "get", "bucket"], ["object", "rm", "bucket", "k"]]) {
      expect((await cli(argv)).code).toBe(2);
    }
  });
});

describe("UC-TS-SQL-01 sql commands (component)", () => {
  it("exec prints the row count, query prints JSON rows", async () => {
    expect((await cli(["sql", "exec", "insert", "1", "2"])).out).toEqual(["2"]);
    expect((await cli(["sql", "query", "select ?", "x"])).out).toEqual(['[{"sql":"select ?","params":["x"]}]']);
  });
});

describe("UC-TS-SQL-N1 sql commands (component)", () => {
  it("missing SQL or unknown action → 2", async () => {
    for (const argv of [["sql"], ["sql", "query"], ["sql", "drop", "x"]]) {
      expect((await cli(argv)).code).toBe(2);
    }
  });
});

describe("UC-TS-TOKEN-01 token verify (component)", () => {
  it("prints the claims as JSON", async () => {
    expect((await cli(["token", "verify", "good"])).out).toEqual(['{"sub":"u"}']);
  });
});

describe("UC-TS-TOKEN-N1 token verify (component)", () => {
  it("rejected → 4, bad arity → 2", async () => {
    expect(await cli(["token", "verify", "bad"])).toEqual({ code: 4, out: [], err: ["error: token rejected: signature"] });
    for (const argv of [["token"], ["token", "verify"], ["token", "check", "good"], ["token", "verify", "a", "b"]]) {
      expect((await cli(argv)).code).toBe(2);
    }
  });
});

describe("UC-TS-LLM-01 complete (component)", () => {
  it("sends one user message with the model and prints the text", async () => {
    expect((await cli(["complete", "--prompt", "hello"])).out).toEqual(["reply via example-model"]);
  });
});

describe("UC-TS-LLM-N1 complete (component)", () => {
  it("no match → 3, missing --prompt → 2", async () => {
    expect((await cli(["complete", "--prompt", "other"])).code).toBe(3);
    expect((await cli(["complete"])).code).toBe(2);
  });

  it("unexpected errors propagate", async () => {
    const broken = fakes({
      store: { ...new MemoryStore(), get: () => { throw new Error("boom"); } } as unknown as Services["store"],
    });
    await expect(cli(["store", "get", "k"], broken)).rejects.toThrow("boom");
  });
});

describe("UC-TS-PERSIST-01 greeting commands (component)", () => {
  it("create, get and list return JSON records through the greeting use-case boundary", async () => {
    const services = fakes();
    const created = await cli(["greeting", "create", "--name", "  Ada "], services);
    expect(created.code).toBe(0);
    expect(JSON.parse(created.out[0] as string)).toEqual({
      id: "g-1",
      name: "Ada",
      locale: "en",
      message: "Hello, Ada!",
      createdAt: "1970-01-01T00:16:40.000Z",
    });
    expect((await cli(["greeting", "get", "g-1"], services)).out).toEqual(created.out);
    expect((await cli(["greeting", "list"], services)).out).toEqual([`[${created.out[0] as string}]`]);
    const spanish = await cli(["greeting", "create", "--name", "Ada", "--lang", "es"], fakes());
    expect(JSON.parse(spanish.out[0] as string)).toMatchObject({ locale: "es", message: "¡Hola, Ada!" });
  });
});

describe("UC-TS-PERSIST-N1 greeting commands (component)", () => {
  it("reports blank name, missing flag, missing id, invalid id and bad arity", async () => {
    const services = fakes();
    expect(await cli(["greeting", "create", "--name", "  "], services)).toEqual({
      code: 1,
      out: [],
      err: ["error: name must not be empty or blank"],
    });
    expect((await cli(["greeting", "create"], services)).err).toEqual(["error: missing required flag --name <value>"]);
    expect((await cli(["greeting", "create", "--name", "Ada", "extra"], services)).code).toBe(2);
    expect(await cli(["greeting", "get", "absent"], services)).toEqual({
      code: 3,
      out: [],
      err: ["error: greeting not found: absent"],
    });
    expect((await cli(["greeting", "get", "bad id"], services)).err).toEqual(["error: invalid greeting id bad id"]);
    for (const argv of [["greeting"], ["greeting", "get"], ["greeting", "get", "a", "b"], ["greeting", "list", "x"], ["greeting", "delete", "g-1"]]) {
      expect((await cli(argv, services)).code).toBe(2);
    }
  });
});
