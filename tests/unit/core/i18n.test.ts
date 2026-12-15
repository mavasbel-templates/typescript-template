import { describe, expect, it } from "vitest";
import {
  DEFAULT_TAG,
  candidates,
  chain,
  interpolate,
  lookup,
  negotiate,
  toBundle,
  type Bundle,
} from "../../../src/core/i18n.js";

const bundles: Record<string, Bundle> = {
  en: { hello: "Hello, {name}!", only_en: "en" },
  es: { hello: "¡Hola, {name}!", only_es: "es" },
  "es-MX": { hello: "¡Qué onda, {name}!" },
};
const bundleFor = (tag: string): Bundle | undefined => bundles[tag];

describe("UC-TS-I18N-01 negotiation and lookup", () => {
  it("normalises POSIX locale names to tags", () => {
    expect(DEFAULT_TAG).toBe("en");
    expect(candidates("es_MX.UTF-8")).toEqual(["es-MX", "es"]);
    expect(candidates("es-mx")).toEqual(["es-MX", "es"]);
    expect(candidates("ES")).toEqual(["es"]);
    expect(candidates("de_DE@euro")).toEqual(["de-DE", "de"]);
    expect(candidates("fil")).toEqual(["fil"]);
    expect(chain("es_MX")).toEqual(["es-MX", "es", "en"]);
    expect(chain("en")).toEqual(["en", "en"]);
  });

  it("negotiates the first available candidate in order", () => {
    const has = (tag: string): boolean => tag in bundles;
    expect(negotiate(["fr", "es_MX.UTF-8"], has)).toBe("es-MX");
    expect(negotiate(["es_AR"], has)).toBe("es");
    expect(negotiate(["fr", "C"], has)).toBe("en");
    expect(negotiate([], has)).toBe("en");
  });

  it("looks up along exact → base → en", () => {
    expect(lookup("hello", "es-MX", bundleFor)).toBe("¡Qué onda, {name}!");
    expect(lookup("only_es", "es-MX", bundleFor)).toBe("es");
    expect(lookup("only_en", "es-MX", bundleFor)).toBe("en");
    expect(lookup("hello", "C", bundleFor)).toBe("Hello, {name}!");
  });

  it("interpolates every placeholder", () => {
    expect(interpolate("{a}-{b}-{a}", { a: "1", b: "2" })).toBe("1-2-1");
    expect(interpolate("none", {})).toBe("none");
  });

  it("accepts a flat bundle of strings", () => {
    const data = { a: "x", b: "y" };
    expect(toBundle(data, "en")).toBe(data);
    expect(toBundle({}, "en")).toEqual({});
  });
});

describe("UC-TS-I18N-N1 invalid tags, missing keys and placeholders, malformed bundles", () => {
  it("drops invalid tags (C, POSIX, paths, overlong)", () => {
    for (const raw of ["C", "POSIX", "", "../etc", "e", "abcd", "es-MEX", "es-M1", "x es", "es-MX-x", "1es"]) {
      expect(candidates(raw)).toEqual([]);
    }
  });

  it("missing key in the whole chain → exit 3", () => {
    expect(() => lookup("nope", "es-MX", bundleFor)).toThrow(
      expect.objectContaining({ exitCode: 3, key: "error.translation_missing", vars: { key: "nope" } }),
    );
    expect(() => lookup("toString", "en", bundleFor)).toThrow(expect.objectContaining({ exitCode: 3 }));
    expect(() => lookup("hello", "en", () => undefined)).toThrow(expect.objectContaining({ exitCode: 3 }));
  });

  it("missing placeholder var → exit 2", () => {
    expect(() => interpolate("{a} {b}", { a: "1" })).toThrow(
      expect.objectContaining({ exitCode: 2, key: "error.placeholder_missing", vars: { name: "b" } }),
    );
    expect(() => interpolate("{toString}", {})).toThrow(expect.objectContaining({ exitCode: 2 }));
  });

  it("malformed bundle → exit 2", () => {
    for (const data of [null, [], "x", { a: 1 }, { a: "x", b: null }]) {
      expect(() => toBundle(data, "es")).toThrow(
        expect.objectContaining({ exitCode: 2, key: "error.bundle_malformed", vars: { tag: "es" } }),
      );
    }
  });
});
