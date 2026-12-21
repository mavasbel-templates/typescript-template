import { describe, expect, it } from "vitest";
import { GreetingService } from "../../../src/application/greetingService.js";
import { BlankNameError, MissingError } from "../../../src/core/errors.js";
import { MemoryLocale } from "../../../src/adapters/memoryLocale.js";
import { MemoryPersistence } from "../../../src/persistence/memoryPersistence.js";
import type { GreetingRecord, PersistencePort } from "../../../src/ports/persistencePort.js";

const locale = new MemoryLocale({
  en: { greeting: "Hello, {name}!" },
  es: { greeting: "¡Hola, {name}!" },
});

function service(
  overrides: {
    persistence?: PersistencePort;
    languages?: readonly string[];
    tag?: string;
    nowSeconds?: number;
  } = {},
): GreetingService {
  return new GreetingService({
    persistence: overrides.persistence ?? new MemoryPersistence(),
    locale:
      overrides.tag === "unavailable"
        ? {
            translate: () => {
              throw new Error("no translation");
            },
            negotiate: () => "en",
          }
        : locale,
    ids: { newId: () => "id-1" },
    clock: { nowSeconds: () => overrides.nowSeconds ?? 1_000 },
    languages: overrides.languages ?? [],
  });
}

describe("UC-TS-PERSIST-01 GreetingService", () => {
  it("creates a greeting in the negotiated language and saves the abstraction record", async () => {
    const saved: GreetingRecord[] = [];
    const persistence: PersistencePort = {
      save: async (record) => {
        saved.push(record);
      },
      findById: async () => undefined,
      list: async () => saved,
      close: async () => {},
    };
    const created = await service({ persistence, languages: ["es"] }).createGreeting({ name: "  Ada " });
    expect(created).toEqual({
      id: "id-1",
      name: "Ada",
      locale: "es",
      message: "¡Hola, Ada!",
      createdAt: "1970-01-01T00:16:40.000Z",
    });
    expect(saved).toEqual([created]);
  });

  it("explicit lang wins over configured languages; no languages negotiates en", async () => {
    expect((await service({ languages: ["es"] }).createGreeting({ name: "Ada", lang: "en" })).message).toBe("Hello, Ada!");
    expect((await service().createGreeting({ name: "Ada" })).locale).toBe("en");
  });

  it("gets by id and lists records from persistence", async () => {
    const persistence = new MemoryPersistence();
    const svc = service({ persistence });
    const record: GreetingRecord = {
      id: "a-1",
      name: "Ada",
      locale: "en",
      message: "Hello, Ada!",
      createdAt: "1970-01-01T00:16:40.000Z",
    };
    await persistence.save(record);
    expect(await svc.getGreeting("a-1")).toEqual(record);
    expect(await svc.listGreetings()).toEqual([record]);
  });
});

describe("UC-TS-PERSIST-N1 GreetingService failures", () => {
  it("blank name → BlankNameError, missing record → MissingError, invalid id → BadInputError", async () => {
    const svc = service();
    await expect(svc.createGreeting({ name: "  " })).rejects.toBeInstanceOf(BlankNameError);
    await expect(svc.getGreeting("absent")).rejects.toMatchObject({
      exitCode: 3,
      key: "error.greeting_missing",
      vars: { id: "absent" },
    });
    await expect(svc.getGreeting("../x")).rejects.toMatchObject({ exitCode: 2, key: "error.id_invalid" });
  });

  it("a translator failure key propagates from the core", async () => {
    const missing = service({
      tag: "unavailable",
    });
    await expect(missing.createGreeting({ name: "Ada" })).rejects.toBeInstanceOf(Error);
  });

  it("persistence save failure propagates after a failed lookup reads as missing", async () => {
    const persistence: PersistencePort = {
      save: async () => {
        throw new MissingError("error.persistence_failed", { reason: "Error" });
      },
      findById: async () => undefined,
      list: async () => [],
      close: async () => {},
    };
    const svc = service({ persistence });
    await expect(svc.createGreeting({ name: "Ada" })).rejects.toMatchObject({ key: "error.persistence_failed" });
    await expect(svc.getGreeting("x")).rejects.toMatchObject({ key: "error.greeting_missing" });
  });
});
