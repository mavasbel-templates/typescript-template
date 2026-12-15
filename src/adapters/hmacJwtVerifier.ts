/** HmacJwtVerifier: HS256 tokens verified with node:crypto HMAC and a constant-time compare. */

import { createHmac, timingSafeEqual } from "node:crypto";
import { checkAlgorithm, checkClaims, decodeToken, signatureRejected, type Claims } from "../core/jwt.js";
import type { Secret } from "../core/secret.js";
import type { ClockPort } from "../ports/clockPort.js";
import type { TokenVerifierPort } from "../ports/tokenVerifierPort.js";

export class HmacJwtVerifier implements TokenVerifierPort {
  readonly #secret: Secret;
  readonly #issuer: string;
  readonly #audience: string;
  readonly #clock: ClockPort;

  constructor(secret: Secret, issuer: string, audience: string, clock: ClockPort) {
    this.#secret = secret;
    this.#issuer = issuer;
    this.#audience = audience;
    this.#clock = clock;
  }

  verify(token: string): Claims {
    const decoded = decodeToken(token);
    checkAlgorithm(decoded.header);
    const expected = createHmac("sha256", this.#secret.reveal()).update(decoded.signingInput).digest();
    if (decoded.signature.length !== expected.length || !timingSafeEqual(decoded.signature, expected)) {
      throw signatureRejected();
    }
    checkClaims(decoded.claims, {
      issuer: this.#issuer,
      audience: this.#audience,
      nowSeconds: this.#clock.nowSeconds(),
    });
    return decoded.claims;
  }
}
