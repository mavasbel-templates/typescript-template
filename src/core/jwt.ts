/**
 * Pure JWT (JWS compact, HS256) decoding and claim checks.
 * The signature itself is computed by the adapter.
 */

import { BadInputError, DeniedError, isRecord, parseJson } from "@/core/errors.js";

export type Claims = Readonly<Record<string, unknown>>;

export interface DecodedToken {
  readonly header: Claims;
  readonly claims: Claims;
  readonly signingInput: string;
  readonly signature: Uint8Array;
}

export interface Expected {
  readonly issuer: string;
  readonly audience: string;
  readonly nowSeconds: number;
}

const SEGMENT = /^[\w-]+$/;

function segments(token: string): [string, string, string] {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts.every((part) => SEGMENT.test(part))) {
    throw new BadInputError("error.token_malformed");
  }
  return parts as [string, string, string];
}

function decodeJson(segment: string): Claims {
  const value = parseJson(Buffer.from(segment, "base64url").toString("utf8"));
  if (!isRecord(value)) {
    throw new BadInputError("error.token_malformed");
  }
  return value;
}

export function decodeToken(token: string): DecodedToken {
  const [header, claims, signature] = segments(token);
  return {
    header: decodeJson(header),
    claims: decodeJson(claims),
    signingInput: `${header}.${claims}`,
    signature: Buffer.from(signature, "base64url"),
  };
}

function reject(reason: string): DeniedError {
  return new DeniedError("error.token_rejected", { reason });
}

/** Only HS256 is accepted (rejects `none` and every other algorithm). */
export function checkAlgorithm(header: Claims): void {
  if (header["alg"] !== "HS256") {
    throw reject("alg");
  }
}

export function checkClaims(claims: Claims, expected: Expected): void {
  const { exp, nbf, iss, aud } = claims;
  if (typeof exp !== "number" || expected.nowSeconds >= exp) {
    throw reject("exp");
  }
  if (typeof nbf === "number" && expected.nowSeconds < nbf) {
    throw reject("nbf");
  }
  if (iss !== expected.issuer) {
    throw reject("iss");
  }
  const audiences: unknown[] = Array.isArray(aud) ? aud : [aud];
  if (!audiences.includes(expected.audience)) {
    throw reject("aud");
  }
}

export function signatureRejected(): DeniedError {
  return reject("signature");
}
