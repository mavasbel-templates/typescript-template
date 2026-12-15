import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import {
  Secret,
  checkAllowed,
  mask,
  parseEnvFile,
  readVaultSecret,
  splitSecretName,
} from "../../../src/core/secret.js";

const vault = (data: unknown): unknown => ({ "app/db": { data: { data, metadata: { version: 1 } } } });

describe("UC-TS-SECRETS-01 masking and parsing", () => {
  it("masks: first 4 + **** above 8 characters, else ****", () => {
    expect(mask("123456789")).toBe("1234****");
    expect(mask("12345678")).toBe("****");
    expect(mask("")).toBe("****");
  });

  it("Secret masks in string, JSON and inspect; reveal returns the value", () => {
    const secret = new Secret("example-token-not-real");
    expect(secret.reveal()).toBe("example-token-not-real");
    expect(String(secret)).toBe("exam****");
    expect(`${secret}`).toBe("exam****");
    expect(JSON.stringify({ secret })).toBe('{"secret":"exam****"}');
    expect(inspect(secret)).toBe("Secret(exam****)");
    expect(inspect(new Secret("short"))).toBe("Secret(****)");
    expect(JSON.stringify(new Secret("short"))).toBe('"****"');
  });

  it("parses KEY=VALUE lines with export, comments, blanks and quotes", () => {
    const text = [
      "# comment",
      "",
      "  ",
      "PLAIN=value",
      "export EXPORTED=e",
      "export\tTABBED=t",
      "export  TWO_SPACES=s",
      'DOUBLE="a b"',
      "SINGLE='c d'",
      "EMPTY=",
      'EMPTY_QUOTED=""',
      "_U1=$HOME",
      "EQ=a=b",
      "  INDENTED=i  ",
      "CRLF=r\r",
      "LAST=l",
    ].join("\n");
    const values = Object.fromEntries(parseEnvFile(text));
    expect(values).toEqual({
      PLAIN: "value",
      EXPORTED: "e",
      TABBED: "t",
      TWO_SPACES: "s",
      DOUBLE: "a b",
      SINGLE: "c d",
      EMPTY: "",
      EMPTY_QUOTED: "",
      _U1: "$HOME",
      EQ: "a=b",
      INDENTED: "i",
      CRLF: "r",
      LAST: "l",
    });
    expect(Object.fromEntries(parseEnvFile("A=1\r\nB= 2 "))).toEqual({ A: "1", B: "2" });
    expect(Object.fromEntries(parseEnvFile("A='#x'"))).toEqual({ A: "#x" });
  });

  it("splits <path>#<key> and reads a KV-v2 shaped document", () => {
    expect(splitSecretName("app/db#password")).toEqual(["app/db", "password"]);
    expect(splitSecretName("a#b#c")).toEqual(["a", "b#c"]);
    expect(() => checkAllowed("app/db", ["x", "app/db"])).not.toThrow();
    expect(readVaultSecret(vault({ password: "example-pass-not-real" }), "app/db", "password")).toBe(
      "example-pass-not-real",
    );
  });
});

describe("UC-TS-SECRETS-N1 malformed lines, names, denied paths and shapes", () => {
  it("malformed line → exit 2 with the line number only", () => {
    const cases: [string, string][] = [
      ["A=1\nnot a line", "2"],
      ["1A=x", "1"],
      ["A B=x", "1"],
      ['A="open', "1"],
      ["A='open\"", "1"],
      ['A="', "1"],
      ["A='", "1"],
      ["exportA B=1", "1"],
      ["=x", "1"],
      ["A-B=x", "1"],
      ["export =x", "1"],
      ["A=x\ry", "1"],
    ];
    for (const [text, line] of cases) {
      expect(() => parseEnvFile(text)).toThrow(
        expect.objectContaining({ exitCode: 2, key: "error.secrets_line_malformed", vars: { line } }),
      );
    }
    expect(() => parseEnvFile("A=1\nA B=example-value")).toThrow(
      expect.not.objectContaining({ message: expect.stringContaining("example-value") }),
    );
  });

  it("invalid secret name → exit 2", () => {
    for (const name of ["nohash", "#key", "path#", ""]) {
      expect(() => splitSecretName(name)).toThrow(
        expect.objectContaining({ exitCode: 2, key: "error.secret_name_invalid", vars: { name } }),
      );
    }
  });

  it("path outside the allow-list → exit 4", () => {
    expect(() => checkAllowed("app/other", ["app/db"])).toThrow(
      expect.objectContaining({ exitCode: 4, key: "error.secret_denied", vars: { path: "app/other" } }),
    );
  });

  it("malformed shape → exit 2, missing path or key → exit 3", () => {
    const malformed = expect.objectContaining({ exitCode: 2, key: "error.secrets_file_malformed", vars: {} });
    for (const document of [null, [], { "app/db": null }, { "app/db": { data: null } }, { "app/db": { data: { data: [] } } }]) {
      expect(() => readVaultSecret(document, "app/db", "password")).toThrow(malformed);
    }
    expect(() => readVaultSecret(vault({ password: 1 }), "app/db", "password")).toThrow(malformed);
    const missing = expect.objectContaining({ exitCode: 3, key: "error.secret_missing", vars: { name: "app/db#password" } });
    expect(() => readVaultSecret({}, "app/db", "password")).toThrow(missing);
    expect(() => readVaultSecret(vault({}), "app/db", "password")).toThrow(missing);
    expect(() => readVaultSecret(vault({}), "app/db", "toString")).toThrow(expect.objectContaining({ exitCode: 3 }));
    expect(() => readVaultSecret({}, "constructor", "k")).toThrow(expect.objectContaining({ exitCode: 3 }));
  });
});
