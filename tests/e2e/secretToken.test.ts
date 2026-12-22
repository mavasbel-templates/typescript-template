import { join } from "node:path";
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { compose, type Env } from "@/composition.js";
import { TOKEN_KEY, cli, segment, sign, useWorkspace, write } from "@tests/e2e/helpers.js";

const workspace = useWorkspace();

const silent = { out: (): void => {}, err: (): void => {} };
const reveal = (name: string, env: Env = {}): string => compose(env, silent, workspace()).secrets.get(name).reveal();
const VAULT = { "app/db": { data: { data: { password: "example-pass-not-real" }, metadata: { version: 1 } } } };
const vaultEnv = { SECRETS_BACKEND: "vault-shape", SECRETS_ALLOWED_PATHS: "app/other,app/db" };

afterEach(() => {
  vi.useRealTimers();
});

describe("UC-TS-SECRETS-01 secret check (e2e)", () => {
  it("prints the masked value from the default .env", async () => {
    write(".env", "API_TOKEN=example-token-not-real\nSHORT=12345678\nNINE=123456789\n");
    expect(await cli(["secret", "check", "API_TOKEN"])).toEqual({ code: 0, out: ["API_TOKEN=exam****"], err: [] });
    expect((await cli(["secret", "check", "SHORT"])).out).toEqual(["SHORT=****"]);
    expect((await cli(["secret", "check", "NINE"], { SECRETS_BACKEND: "envfile" })).out).toEqual(["NINE=1234****"]);
  });

  it("Secret masks itself in JSON and inspect", () => {
    write(".env", "API_TOKEN=example-token-not-real\nS=short\n");
    const secret = compose({}, silent, workspace()).secrets.get("API_TOKEN");
    expect(JSON.stringify({ secret })).toBe('{"secret":"exam****"}');
    expect(inspect(secret)).toBe("Secret(exam****)");
    expect(inspect(compose({}, silent, workspace()).secrets.get("S"))).toBe("Secret(****)");
  });

  it("parses export, comments, blanks, quotes and CRLF in SECRETS_FILE", () => {
    write(
      "s.env",
      [
        "# comment",
        "",
        "  ",
        "PLAIN=value",
        "export EXPORTED=e",
        "export\tTABBED=t",
        "export  TWO=s",
        'DOUBLE="a b"',
        "SINGLE='c d'",
        "EMPTY=",
        'EMPTY_QUOTED=""',
        "_U1=$HOME",
        "EQ=a=b",
        "HASH='#x'",
        "  INDENTED=i  ",
        "CRLF=r\r",
        "LAST= l ",
      ].join("\n"),
    );
    const env = { SECRETS_FILE: "s.env" };
    const expected: Record<string, string> = {
      PLAIN: "value",
      EXPORTED: "e",
      TABBED: "t",
      TWO: "s",
      DOUBLE: "a b",
      SINGLE: "c d",
      EMPTY: "",
      EMPTY_QUOTED: "",
      _U1: "$HOME",
      EQ: "a=b",
      HASH: "#x",
      INDENTED: "i",
      CRLF: "r",
      LAST: "l",
    };
    for (const [name, value] of Object.entries(expected)) {
      expect(reveal(name, env)).toBe(value);
    }
  });

  it("reads a KV-v2 shaped file for an allowed path", async () => {
    write("secrets.json", JSON.stringify(VAULT));
    expect(reveal("app/db#password", vaultEnv)).toBe("example-pass-not-real");
    expect(await cli(["secret", "check", "app/db#password"], vaultEnv)).toEqual({
      code: 0,
      out: ["app/db#password=exam****"],
      err: [],
    });
    write("v.json", JSON.stringify({ "a/b": { data: { data: { k: "example-value-x" } } } }));
    expect(reveal("a/b#k", { ...vaultEnv, SECRETS_FILE: "v.json", SECRETS_ALLOWED_PATHS: "a/b" })).toBe("example-value-x");
  });
});

describe("UC-TS-SECRETS-N1 secret check (e2e)", () => {
  it("missing file or key → 3", async () => {
    expect(await cli(["secret", "check", "A"])).toEqual({ code: 3, out: [], err: [`error: file missing: ${join(workspace(), ".env")}`] });
    write(".env", "A=1\n");
    expect(await cli(["secret", "check", "B"])).toEqual({ code: 3, out: [], err: ["error: missing secret B"] });
  });

  it("malformed lines → 2 with the line number only, never the value", async () => {
    const cases: [string, string][] = [
      ["A=1\nnot a line", "2"],
      ["1A=x", "1"],
      ["A B=example-value", "1"],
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
      write(".env", text);
      expect(await cli(["secret", "check", "A"])).toEqual({
        code: 2,
        out: [],
        err: [`error: malformed secrets file at line ${line}`],
      });
    }
  });

  it("vault-shape: denied path → 4 with one audit line; malformed → 2; missing → 3", async () => {
    write("secrets.json", JSON.stringify(VAULT));
    expect(await cli(["secret", "check", "app/x#password"], vaultEnv)).toEqual({
      code: 4,
      out: [],
      err: ["audit event=secret-denied path=app/x", "error: access denied to secret path app/x"],
    });
    expect((await cli(["secret", "check", "app/db#password"], { SECRETS_BACKEND: "vault-shape" })).code).toBe(4);
    expect((await cli(["secret", "check", "app#password"], { ...vaultEnv, SECRETS_ALLOWED_PATHS: "app/db" })).code).toBe(4);
    for (const name of ["nohash", "#key", "path#"]) {
      expect(await cli(["secret", "check", name], vaultEnv)).toEqual({
        code: 2,
        out: [],
        err: [`error: invalid secret name ${name}, expected <path>#<key>`],
      });
    }
    // "Stryker was here!" is the literal Stryker substitutes for the empty default allow-list.
    expect((await cli(["secret", "check", "Stryker was here!#k"], { SECRETS_BACKEND: "vault-shape" })).code).toBe(4);
    write("secrets.json", JSON.stringify({ a: { data: { data: { k: "example-short-path" } } } }));
    expect(reveal("a#k", { ...vaultEnv, SECRETS_ALLOWED_PATHS: "a" })).toBe("example-short-path");
    write("secrets.json", JSON.stringify({ "app/db": { data: { data: { "a#b": "example-hash-key" } } } }));
    expect(reveal("app/db#a#b", vaultEnv)).toBe("example-hash-key");
  });

  it("vault-shape file problems", async () => {
    expect(await cli(["secret", "check", "app/db#password"], vaultEnv)).toEqual({
      code: 3,
      out: [],
      err: [`error: file missing: ${join(workspace(), "secrets.json")}`],
    });
    const malformed = { code: 2, out: [], err: ["error: malformed secrets file"] };
    for (const document of [
      "{",
      "null",
      "[]",
      JSON.stringify({ "app/db": null }),
      JSON.stringify({ "app/db": { data: null } }),
      JSON.stringify({ "app/db": { data: { data: [] } } }),
      JSON.stringify({ "app/db": { data: { data: { password: 1 } } } }),
    ]) {
      write("secrets.json", document);
      expect(await cli(["secret", "check", "app/db#password"], vaultEnv)).toEqual(malformed);
    }
    write("secrets.json", JSON.stringify({ "app/db": { data: { data: {} } } }));
    expect(await cli(["secret", "check", "app/db#password"], vaultEnv)).toEqual({
      code: 3,
      out: [],
      err: ["error: missing secret app/db#password"],
    });
    expect((await cli(["secret", "check", "app/db#toString"], vaultEnv)).code).toBe(3);
    write("secrets.json", "{}");
    expect(await cli(["secret", "check", "app/db#password"], vaultEnv)).toEqual({
      code: 3,
      out: [],
      err: ["error: missing secret app/db#password"],
    });
    expect((await cli(["secret", "check", "constructor#k"], { ...vaultEnv, SECRETS_ALLOWED_PATHS: "constructor" })).code).toBe(3);
  });

  it("bad arity, unknown action and unknown backend → 2", async () => {
    for (const argv of [["secret"], ["secret", "check"], ["secret", "show", "A"], ["secret", "check", "A", "B"]]) {
      expect((await cli(argv)).err).toEqual([expect.stringMatching(/^error: usage: /)]);
    }
    for (const value of ["vault", "toString"]) {
      expect((await cli(["secret", "check", "A"], { SECRETS_BACKEND: value })).err).toEqual([
        `error: invalid configuration SECRETS_BACKEND=${value}`,
      ]);
    }
  });
});

const NOW = 1_000_000;
const claims = { iss: "example-issuer", aud: "example-audience", exp: NOW + 60, sub: "u" };
const verify = (token: string, env: Env = {}) => cli(["token", "verify", token], env);
const rejected = (reason: string) => ({ code: 4, out: [], err: [`error: token rejected: ${reason}`] });

function freezeClock(seconds: number): void {
  vi.useFakeTimers({ toFake: ["Date"], now: seconds * 1000 });
}

describe("UC-TS-TOKEN-01 token verify (e2e)", () => {
  it("prints the claims of a valid HS256 token (defaults: TOKEN_SECRET, example issuer/audience)", async () => {
    write(".env", `TOKEN_SECRET=${TOKEN_KEY}\n`);
    freezeClock(NOW);
    expect(await verify(sign({ alg: "HS256", typ: "JWT" }, claims))).toEqual({ code: 0, out: [JSON.stringify(claims)], err: [] });
    expect((await verify(sign({ alg: "HS256" }, { ...claims, aud: ["x", "example-audience"], nbf: NOW }))).code).toBe(0);
    expect((await verify(sign({ alg: "HS256" }, { ...claims, nbf: String(NOW + 100) }))).code).toBe(0);
  });

  it("honours TOKEN_SECRET_NAME, TOKEN_ISSUER and TOKEN_AUDIENCE", async () => {
    write(".env", "OTHER_KEY=other-key-value\n");
    freezeClock(NOW);
    const env = { TOKEN_SECRET_NAME: "OTHER_KEY", TOKEN_ISSUER: "iss-2", TOKEN_AUDIENCE: "aud-2" };
    const token = sign({ alg: "HS256" }, { iss: "iss-2", aud: "aud-2", exp: NOW + 1 }, "other-key-value");
    expect((await verify(token, env)).code).toBe(0);
  });

  it("the system clock is read in whole seconds", async () => {
    write(".env", `TOKEN_SECRET=${TOKEN_KEY}\n`);
    vi.useFakeTimers({ toFake: ["Date"], now: NOW * 1000 + 500 });
    expect((await verify(sign({ alg: "HS256" }, { ...claims, exp: NOW + 0.4 }))).code).toBe(0);
    expect((await verify(sign({ alg: "HS256" }, { ...claims, exp: NOW }))).code).toBe(4);
  });
});

describe("UC-TS-TOKEN-N1 token verify (e2e)", () => {
  it("malformed tokens → 2", async () => {
    write(".env", `TOKEN_SECRET=${TOKEN_KEY}\n`);
    const header = segment({ alg: "HS256" });
    for (const token of [
      "a.b",
      "a.b.c.d",
      `${header}.${segment({})}.`,
      `${header}.${segment({})}.a+b`,
      `${header}.${segment({})}.a=`,
      `${header}..sig`,
      `${header}.${Buffer.from("{").toString("base64url")}.sig`,
      `${header}.${segment([1])}.sig`,
      `${header}.${segment(null)}.sig`,
      `${segment("x")}.${segment({})}.sig`,
      `${sign({ alg: "HS256" }, claims)}.extra`,
    ]) {
      expect(await verify(token)).toEqual({ code: 2, out: [], err: ["error: malformed token"] });
    }
  });

  it("alg, signature, exp, nbf, iss and aud failures → 4", async () => {
    write(".env", `TOKEN_SECRET=${TOKEN_KEY}\n`);
    freezeClock(NOW);
    for (const header of [{ alg: "none" }, { alg: "HS512" }, { alg: "hs256" }, {}]) {
      expect(await verify(sign(header, claims))).toEqual(rejected("alg"));
    }
    expect(await verify(sign({ alg: "HS256" }, claims, "wrong-key"))).toEqual(rejected("signature"));
    expect(await verify(sign({ alg: "HS256" }, claims).replace(/\.[^.]+$/, ".AAAA"))).toEqual(rejected("signature"));
    expect(await verify(sign({ alg: "HS256" }, { ...claims, exp: NOW }))).toEqual(rejected("exp"));
    expect(await verify(sign({ alg: "HS256" }, { ...claims, exp: String(NOW + 60) }))).toEqual(rejected("exp"));
    expect(await verify(sign({ alg: "HS256" }, { iss: claims.iss, aud: claims.aud }))).toEqual(rejected("exp"));
    expect(await verify(sign({ alg: "HS256" }, { ...claims, nbf: NOW + 1 }))).toEqual(rejected("nbf"));
    expect(await verify(sign({ alg: "HS256" }, { ...claims, iss: "other" }))).toEqual(rejected("iss"));
    expect(await verify(sign({ alg: "HS256" }, { ...claims, aud: "other" }))).toEqual(rejected("aud"));
    expect(await verify(sign({ alg: "HS256" }, { ...claims, aud: ["other"] }))).toEqual(rejected("aud"));
    expect(await verify(sign({ alg: "HS256" }, { iss: claims.iss, exp: claims.exp }))).toEqual(rejected("aud"));
  });

  it("missing signing secret → 3; bad arity → 2", async () => {
    expect(await verify("a.b.c")).toEqual({ code: 3, out: [], err: [`error: file missing: ${join(workspace(), ".env")}`] });
    for (const argv of [["token"], ["token", "verify"], ["token", "check", "x"], ["token", "verify", "a", "b"]]) {
      expect((await cli(argv)).err).toEqual([expect.stringMatching(/^error: usage: /)]);
    }
  });
});
