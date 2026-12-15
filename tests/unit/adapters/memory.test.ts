import { createHash, createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HmacJwtVerifier } from "../../../src/adapters/hmacJwtVerifier.js";
import { MemoryLocale } from "../../../src/adapters/memoryLocale.js";
import { MemoryObjectStore } from "../../../src/adapters/memoryObjectStore.js";
import { MemoryStore } from "../../../src/adapters/memoryStore.js";
import { SystemClock } from "../../../src/adapters/systemClock.js";
import { Secret } from "../../../src/core/secret.js";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");
const KEY = "example-hmac-key-not-real";

function sign(header: unknown, claims: unknown, key = KEY): string {
  const input = `${b64(header)}.${b64(claims)}`;
  return `${input}.${createHmac("sha256", key).update(input).digest("base64url")}`;
}

const claims = { iss: "example-issuer", aud: "example-audience", exp: 2000, sub: "u" };
const verifier = (now: number): HmacJwtVerifier =>
  new HmacJwtVerifier(new Secret(KEY), "example-issuer", "example-audience", { nowSeconds: () => now });

afterEach(() => {
  vi.useRealTimers();
});

describe("UC-TS-I18N-01 MemoryLocale", () => {
  it("translates and negotiates over the given bundles", () => {
    const locale = new MemoryLocale({ en: { hi: "Hi {name}" }, es: { hi: "Hola {name}" } });
    expect(locale.translate("hi", { name: "Ada" }, "es-MX")).toBe("Hola Ada");
    expect(locale.negotiate(["fr", "es"])).toBe("es");
    expect(locale.negotiate(["toString"])).toBe("en");
  });
});

describe("UC-TS-I18N-N1 MemoryLocale", () => {
  it("missing key → 3, missing placeholder → 2, prototype keys are not bundles", () => {
    const locale = new MemoryLocale({ en: { hi: "Hi {name}" } });
    expect(() => locale.translate("nope", {}, "en")).toThrow(expect.objectContaining({ exitCode: 3 }));
    expect(() => locale.translate("hi", {}, "en")).toThrow(expect.objectContaining({ exitCode: 2 }));
    expect(new MemoryLocale({}).negotiate(["en"])).toBe("en");
    expect(() => new MemoryLocale({}).translate("hi", {}, "en")).toThrow(expect.objectContaining({ exitCode: 3 }));
  });
});

describe("UC-TS-STORE-01 MemoryStore", () => {
  it("puts, gets, lists sorted by prefix and deletes", () => {
    const store = new MemoryStore();
    store.put("b", bytes("2"));
    store.put("a/x", bytes("1"));
    expect(store.get("a/x")).toEqual(bytes("1"));
    expect(store.list("")).toEqual(["a/x", "b"]);
    expect(store.list("a")).toEqual(["a/x"]);
    expect(store.delete("a/x")).toBe(true);
    expect(store.delete("a/x")).toBe(false);
    expect(store.get("a/x")).toBeUndefined();
  });
});

describe("UC-TS-STORE-N1 MemoryStore", () => {
  it("rejects invalid keys on every operation with exit 2", () => {
    const store = new MemoryStore();
    for (const call of [() => store.get(".."), () => store.put("..", bytes("")), () => store.delete("..")]) {
      expect(call).toThrow(expect.objectContaining({ exitCode: 2, key: "error.key_invalid" }));
    }
  });
});

describe("UC-TS-OBJ-01 MemoryObjectStore", () => {
  it("returns body, content type and sha256 etag", () => {
    const objects = new MemoryObjectStore();
    const etag = createHash("sha256").update("body").digest("hex");
    expect(objects.putObject("bucket", "k", bytes("body"), "text/plain")).toBe(etag);
    expect(objects.getObject("bucket", "k")).toEqual({ body: bytes("body"), contentType: "text/plain", etag });
  });
});

describe("UC-TS-OBJ-N1 MemoryObjectStore", () => {
  it("invalid bucket or key → 2, missing → 3", () => {
    const objects = new MemoryObjectStore();
    expect(() => objects.putObject("B", "k", bytes(""), "t")).toThrow(expect.objectContaining({ exitCode: 2, key: "error.bucket_invalid" }));
    expect(() => objects.putObject("bucket", "..", bytes(""), "t")).toThrow(expect.objectContaining({ exitCode: 2, key: "error.key_invalid" }));
    expect(() => objects.getObject("B", "k")).toThrow(expect.objectContaining({ exitCode: 2, key: "error.bucket_invalid" }));
    expect(() => objects.getObject("bucket", "..")).toThrow(expect.objectContaining({ exitCode: 2, key: "error.key_invalid" }));
    objects.putObject("bucket", "k", bytes(""), "t");
    expect(() => objects.getObject("bucket2", "k")).toThrow(
      expect.objectContaining({ exitCode: 3, key: "error.object_missing", vars: { bucket: "bucket2", key: "k" } }),
    );
  });
});

describe("UC-TS-TOKEN-01 HmacJwtVerifier and SystemClock", () => {
  it("returns the claims of a valid HS256 token", () => {
    expect(verifier(1000).verify(sign({ alg: "HS256", typ: "JWT" }, claims))).toEqual(claims);
  });

  it("SystemClock reads whole seconds", () => {
    vi.useFakeTimers({ now: 12_345_678 });
    expect(new SystemClock().nowSeconds()).toBe(12_345);
  });
});

describe("UC-TS-TOKEN-N1 HmacJwtVerifier", () => {
  const rejected = (reason: string): unknown => expect.objectContaining({ exitCode: 4, vars: { reason } });

  it("rejects alg none, bad signature, wrong length signature and expired tokens", () => {
    expect(() => verifier(1000).verify(sign({ alg: "none" }, claims))).toThrow(rejected("alg"));
    expect(() => verifier(1000).verify(sign({ alg: "HS256" }, claims, "other-key"))).toThrow(rejected("signature"));
    const short = sign({ alg: "HS256" }, claims).replace(/\.[^.]+$/, ".AAAA");
    expect(() => verifier(1000).verify(short)).toThrow(rejected("signature"));
    expect(() => verifier(2000).verify(sign({ alg: "HS256" }, claims))).toThrow(rejected("exp"));
    expect(() => verifier(1000).verify("x.y")).toThrow(expect.objectContaining({ exitCode: 2 }));
  });
});
