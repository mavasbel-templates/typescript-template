import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compose } from "../../src/composition.js";
import { EN_MESSAGES, ES_MESSAGES } from "../../src/core/messages.js";
import { cli, useWorkspace, write } from "./helpers.js";

const workspace = useWorkspace();
const silent = { out: (): void => {}, err: (): void => {} };

const shipped = (tag: string): Record<string, string> =>
  JSON.parse(readFileSync(new URL(`../../locales/${tag}.json`, import.meta.url), "utf8")) as Record<string, string>;

/** A custom bundle directory where every tag answers with its own name. */
function customLocales(): Record<string, string> {
  for (const tag of ["en", "es", "es-MX", "de", "fil"]) {
    write(`loc/${tag}.json`, JSON.stringify({ greeting: `${tag}:{name}`, [`only.${tag}`]: tag }));
  }
  write("loc/en.json", JSON.stringify({ ...EN_MESSAGES, greeting: "en:{name}", "only.en": "en" }));
  return { LOCALE_DIR: "loc" };
}

describe("UC-TS-01 greet (e2e)", () => {
  it("greets with the gen-1 form and the greet verb", async () => {
    expect(await cli(["--name", "Ada"])).toEqual({ code: 0, out: ["Hello, Ada!"], err: [] });
    expect(await cli(["greet", "--name", "  Ada  "])).toEqual({ code: 0, out: ["Hello, Ada!"], err: [] });
  });
});

describe("UC-TS-N1 greet (e2e)", () => {
  it("blank → 1, missing flag or value → 2", async () => {
    expect(await cli(["--name", "   "])).toEqual({ code: 1, out: [], err: ["error: name must not be empty or blank"] });
    expect(await cli([])).toEqual({ code: 2, out: [], err: ["error: missing required flag --name <value>"] });
    expect(await cli(["--name"])).toEqual({ code: 2, out: [], err: ["error: missing required flag --name <value>"] });
  });
});

describe("UC-TS-I18N-01 locale selection and bundles (e2e)", () => {
  it("embedded English equals locales/en.json; es covers every key", () => {
    expect(EN_MESSAGES).toEqual(shipped("en"));
    expect(ES_MESSAGES).toEqual(shipped("es"));
    expect(Object.keys(shipped("es")).sort()).toEqual(Object.keys(EN_MESSAGES).sort());
  });

  it("--lang wins over APP_LOCALE, which wins over LC_ALL, which wins over LANG", async () => {
    expect((await cli(["--name", "Ada", "--lang", "es"])).out).toEqual(["¡Hola, Ada!"]);
    expect((await cli(["--lang", "es", "--name", "Ada"])).out).toEqual(["¡Hola, Ada!"]);
    expect((await cli(["--name", "Ada", "--lang", "en"], { APP_LOCALE: "es" })).out).toEqual(["Hello, Ada!"]);
    expect((await cli(["--name", "Ada"], { APP_LOCALE: "es_MX.UTF-8", LANG: "en" })).out).toEqual(["¡Hola, Ada!"]);
    expect((await cli(["--name", "Ada"], { APP_LOCALE: "fr", LC_ALL: "es" })).out).toEqual(["¡Hola, Ada!"]);
    expect((await cli(["--name", "Ada"], { LC_ALL: "en", LANG: "es" })).out).toEqual(["Hello, Ada!"]);
    expect((await cli(["--name", "Ada"], { LANG: "es_ES.UTF-8" })).out).toEqual(["¡Hola, Ada!"]);
    expect((await cli(["--name", "Ada"], { APP_LOCALE: "", LANG: "es" })).out).toEqual(["¡Hola, Ada!"]);
    expect((await cli(["--name", "Ada", "--lang"], { LANG: "es" })).out).toEqual(["¡Hola, Ada!"]);
  });

  it("normalises tags and walks exact → base → en", async () => {
    const env = customLocales();
    const greetIn = async (lang: string): Promise<string | undefined> => (await cli(["--name", "A", "--lang", lang], env)).out[0];
    expect(await greetIn("es_MX.UTF-8")).toBe("es-MX:A");
    expect(await greetIn("es-mx")).toBe("es-MX:A");
    expect(await greetIn("ES")).toBe("es:A");
    expect(await greetIn("es_AR")).toBe("es:A");
    expect(await greetIn("de_DE@euro")).toBe("de:A");
    expect(await greetIn("fil")).toBe("fil:A");
    expect(await greetIn("fr")).toBe("en:A");
    write("loc/es-MX.json", JSON.stringify({ greeting: "es-MX:{name}" }));
    write("loc/es.json", JSON.stringify({ greeting: "es:{name}", "error.key_missing": "es-key {key}" }));
    expect((await cli(["store", "get", "k", "--lang", "es-MX"], env)).err).toEqual(["error: es-key k"]);
    expect((await cli(["store", "get", "k", "--lang", "es-MX"], env)).code).toBe(3);
    expect((await cli(["--name", " ", "--lang", "es-MX"], env)).err).toEqual(["error: name must not be empty or blank"]);
  });

  it("negotiation returns the normalised tag of an existing bundle", () => {
    const env = customLocales();
    expect(compose(env, silent, workspace()).locale.negotiate(["es_mx"])).toBe("es-MX");
    expect(compose({ LOCALE_BACKEND: "memory" }, silent, workspace()).locale.negotiate(["fr", "es"])).toBe("es");
  });

  it("skips a missing base bundle on the way to en", async () => {
    write("loc/en.json", JSON.stringify({ ...EN_MESSAGES, greeting: "en:{name}" }));
    write("loc/pt-BR.json", JSON.stringify({ other: "x" }));
    expect((await cli(["--name", "A", "--lang", "pt-BR"], { LOCALE_DIR: "loc" })).out).toEqual(["en:A"]);
  });

  it("an argument that looks like a tag is not a --lang value", async () => {
    expect((await cli(["es"])).err).toEqual(["error: missing required flag --name <value>"]);
  });

  it("interpolates every placeholder occurrence", async () => {
    write("loc/en.json", JSON.stringify({ greeting: "{name}-{name}" }));
    expect((await cli(["--name", "A"], { LOCALE_DIR: "loc" })).out).toEqual(["A-A"]);
  });

  it("LOCALE_BACKEND=memory serves the embedded bundles", async () => {
    expect((await cli(["--name", "Ada", "--lang", "es"], { LOCALE_BACKEND: "memory" })).out).toEqual(["¡Hola, Ada!"]);
    expect((await cli(["--name", "Ada", "--lang", "fr"], { LOCALE_BACKEND: "memory" })).out).toEqual(["Hello, Ada!"]);
    expect((await cli(["--name", "Ada"], { LOCALE_BACKEND: "file" })).out).toEqual(["Hello, Ada!"]);
  });
});

describe("UC-TS-I18N-N1 invalid tags, malformed bundles, missing keys and placeholders (e2e)", () => {
  it("invalid tags never reach the file system and fall back to en", async () => {
    const env = customLocales();
    write("evil.json", JSON.stringify({ greeting: "evil:{name}" }));
    // "Stryker was here" is the literal Stryker substitutes for an empty array: an invalid tag must not yield any tag.
    write("loc/Stryker was here.json", JSON.stringify({ greeting: "phantom:{name}" }));
    for (const lang of ["C", "POSIX", "", "../evil", "e", "abcd", "es-MEX", "es-M1", "x es", "es-MX-x", "1es", "es\nx"]) {
      expect((await cli(["--name", "A", "--lang", lang], env)).out).toEqual(["en:A"]);
    }
  });

  it("malformed bundle → 2; when even en is malformed the bare key is printed", async () => {
    write("loc/en.json", JSON.stringify(EN_MESSAGES));
    for (const bad of ["{", "[]", "null", '"x"', JSON.stringify({ greeting: 1 }), JSON.stringify({ a: "x", greeting: null })]) {
      write("loc/es.json", bad);
      expect(await cli(["--name", "A", "--lang", "es"], { LOCALE_DIR: "loc" })).toEqual({
        code: 2,
        out: [],
        err: ["error: malformed locale bundle es"],
      });
    }
    write("loc/en.json", "{");
    expect(await cli(["--name", "A"], { LOCALE_DIR: "loc" })).toEqual({ code: 2, out: [], err: ["error: error.bundle_malformed"] });
  });

  it("missing key in the whole chain → 3; prototype names are not keys", async () => {
    write("loc/en.json", JSON.stringify({ "error.translation_missing": "missing {key}" }));
    expect(await cli(["--name", "A"], { LOCALE_DIR: "loc" })).toEqual({ code: 3, out: [], err: ["error: missing greeting"] });
    write("loc/en.json", JSON.stringify({ greeting: "{toString}" }));
    expect((await cli(["--name", "A"], { LOCALE_DIR: "loc" })).code).toBe(2);
  });

  it("missing placeholder var → 2", async () => {
    write("loc/en.json", JSON.stringify({ ...EN_MESSAGES, greeting: "Hi {name} {other}" }));
    expect(await cli(["--name", "A"], { LOCALE_DIR: "loc" })).toEqual({
      code: 2,
      out: [],
      err: ["error: missing value for placeholder other"],
    });
  });

  it("unknown LOCALE_BACKEND → 2 and the error is printed untranslated", async () => {
    for (const value of ["x", "toString"]) {
      expect(await cli(["--name", "A"], { LOCALE_BACKEND: value })).toEqual({
        code: 2,
        out: [],
        err: ["error: error.config_invalid"],
      });
    }
  });
});
