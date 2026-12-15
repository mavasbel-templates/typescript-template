import { describe, expect, it } from "vitest";
import { checkAlgorithm, checkClaims, decodeToken, signatureRejected } from "../../../src/core/jwt.js";

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");
const expected = { issuer: "example-issuer", audience: "example-audience", nowSeconds: 1000 };
const good = { iss: "example-issuer", aud: "example-audience", exp: 1001 };
const rejected = (reason: string): unknown =>
  expect.objectContaining({ exitCode: 4, key: "error.token_rejected", vars: { reason } });

describe("UC-TS-TOKEN-01 decode and claim checks", () => {
  it("decodes header, claims, signing input and signature bytes", () => {
    const token = `${b64({ alg: "HS256" })}.${b64({ sub: "u" })}.AQID_-8`;
    const decoded = decodeToken(token);
    expect(decoded.header).toEqual({ alg: "HS256" });
    expect(decoded.claims).toEqual({ sub: "u" });
    expect(decoded.signingInput).toBe(`${b64({ alg: "HS256" })}.${b64({ sub: "u" })}`);
    expect([...decoded.signature]).toEqual([1, 2, 3, 255, 239]);
  });

  it("accepts HS256 and valid claims (aud string or array, nbf reached)", () => {
    expect(() => checkAlgorithm({ alg: "HS256" })).not.toThrow();
    expect(() => checkClaims(good, expected)).not.toThrow();
    expect(() => checkClaims({ ...good, aud: ["x", "example-audience"] }, expected)).not.toThrow();
    expect(() => checkClaims({ ...good, nbf: 1000 }, expected)).not.toThrow();
    expect(() => checkClaims({ ...good, nbf: "2000" }, expected)).not.toThrow();
  });
});

describe("UC-TS-TOKEN-N1 malformed and rejected tokens", () => {
  it("malformed token → exit 2", () => {
    const malformed = expect.objectContaining({ exitCode: 2, key: "error.token_malformed", vars: {} });
    const header = b64({ alg: "HS256" });
    for (const token of [
      "",
      "a.b",
      "a.b.c.d",
      `${header}.${b64({})}.`,
      `${header}.${b64({})}.a+b`,
      `${header}.${b64({})}.a=`,
      `${header}..sig`,
      `${header}.${Buffer.from("{").toString("base64url")}.sig`,
      `${header}.${b64([1])}.sig`,
      `${header}.${b64(null)}.sig`,
      `${b64("x")}.${b64({})}.sig`,
      `${header}.${b64({})}.sig.extra`,
    ]) {
      expect(() => decodeToken(token)).toThrow(malformed);
    }
  });

  it("alg other than HS256 (none included) → exit 4", () => {
    for (const header of [{ alg: "none" }, { alg: "HS512" }, { alg: "hs256" }, {}]) {
      expect(() => checkAlgorithm(header)).toThrow(rejected("alg"));
    }
  });

  it("exp, nbf, iss and aud failures → exit 4", () => {
    expect(() => checkClaims({ ...good, exp: 1000 }, expected)).toThrow(rejected("exp"));
    expect(() => checkClaims({ ...good, exp: "2000" }, expected)).toThrow(rejected("exp"));
    expect(() => checkClaims({ iss: good.iss, aud: good.aud }, expected)).toThrow(rejected("exp"));
    expect(() => checkClaims({ ...good, nbf: 1001 }, expected)).toThrow(rejected("nbf"));
    expect(() => checkClaims({ ...good, iss: "other" }, expected)).toThrow(rejected("iss"));
    expect(() => checkClaims({ ...good, aud: "other" }, expected)).toThrow(rejected("aud"));
    expect(() => checkClaims({ ...good, aud: ["other"] }, expected)).toThrow(rejected("aud"));
    expect(() => checkClaims({ iss: good.iss, exp: good.exp }, expected)).toThrow(rejected("aud"));
    expect(signatureRejected()).toEqual(rejected("signature"));
  });
});
