import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AppError,
  BadInputError,
  BlankNameError,
  DeniedError,
  MissingError,
  isRecord,
  parseJson,
} from "../../../src/core/errors.js";
import { greet } from "../../../src/core/greet.js";
import { isValidKey, validateBucket, validateKey } from "../../../src/core/keys.js";
import { EN_MESSAGES, ES_MESSAGES } from "../../../src/core/messages.js";

const readLocale = (tag: string): Record<string, string> =>
  JSON.parse(readFileSync(new URL(`../../../locales/${tag}.json`, import.meta.url), "utf8")) as Record<string, string>;

describe("errors carry exit code, key and vars", () => {
  it("maps each error class to its exit code", () => {
    const cases: [AppError, number][] = [
      [new BlankNameError(), 1],
      [new BadInputError("k"), 2],
      [new MissingError("k"), 3],
      [new DeniedError("k"), 4],
    ];
    for (const [error, code] of cases) {
      expect(error).toBeInstanceOf(AppError);
      expect(error).toBeInstanceOf(Error);
      expect(error.exitCode).toBe(code);
    }
    const error = new MissingError("error.key_missing", { key: "a" });
    expect(error.key).toBe("error.key_missing");
    expect(error.message).toBe("error.key_missing");
    expect(error.vars).toEqual({ key: "a" });
    expect(new BadInputError("k").vars).toEqual({});
    expect(new MissingError("k").vars).toEqual({});
    expect(new DeniedError("k").vars).toEqual({});
    expect(new BlankNameError().key).toBe("error.name_blank");
    expect(new BlankNameError().vars).toEqual({});
  });

  it("parseJson parses and yields undefined on a syntax error", () => {
    expect(parseJson('{"a":1}')).toEqual({ a: 1 });
    expect(parseJson("{")).toBeUndefined();
  });

  it("isRecord accepts only plain objects", () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord("x")).toBe(false);
  });
});

describe("UC-TS-01 greet", () => {
  const t = (key: string, vars: Readonly<Record<string, string>>): string => `${key}:${vars["name"]}`;

  it("greets the trimmed name through the translator", () => {
    expect(greet("Ada", t)).toBe("greeting:Ada");
    expect(greet("  Ada  ", t)).toBe("greeting:Ada");
  });
});

describe("UC-TS-N1 greet rejects blank names", () => {
  it("throws BlankNameError for empty and blank names", () => {
    const t = (): string => "unused";
    expect(() => greet("", t)).toThrow(BlankNameError);
    expect(() => greet("   ", t)).toThrow(BlankNameError);
  });
});

describe("UC-TS-STORE-01 key and bucket grammar", () => {
  it("accepts valid keys and buckets", () => {
    for (const key of ["a", "A-z_0.9", "a/b/c", ".hidden", "a/...x"]) {
      expect(isValidKey(key)).toBe(true);
      expect(validateKey(key)).toBe(key);
    }
    for (const bucket of ["abc", "a.b-c", "0" + "a".repeat(61) + "9"]) {
      expect(validateBucket(bucket)).toBe(bucket);
    }
  });
});

describe("UC-TS-STORE-N1 invalid keys and buckets", () => {
  it("rejects bad keys with exit 2", () => {
    for (const key of ["", "/a", "a/", "a//b", "a b", "a~b", ".", "..", "a/../b", "a/.", "x\ny"]) {
      expect(isValidKey(key)).toBe(false);
      expect(() => validateKey(key)).toThrow(expect.objectContaining({ exitCode: 2, key: "error.key_invalid", vars: { key } }));
    }
  });

  it("rejects bad buckets with exit 2", () => {
    for (const bucket of ["ab", "Abc", "-ab", "ab-", "a_b", "a".repeat(64), "abc\n", " abc"]) {
      expect(() => validateBucket(bucket)).toThrow(
        expect.objectContaining({ exitCode: 2, key: "error.bucket_invalid", vars: { bucket } }),
      );
    }
  });
});

describe("UC-TS-I18N-01 shipped bundles", () => {
  it("embedded messages equal locales/en.json and locales/es.json, with the same keys", () => {
    expect(EN_MESSAGES).toEqual(readLocale("en"));
    expect(ES_MESSAGES).toEqual(readLocale("es"));
    expect(Object.keys(readLocale("es")).sort()).toEqual(Object.keys(EN_MESSAGES).sort());
  });
});
