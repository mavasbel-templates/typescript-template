/** TokenVerifierPort (OIDC-shape): verifies a token and returns its claims. */

import type { Claims } from "../core/jwt.js";

export interface TokenVerifierPort {
  verify(token: string): Claims;
}
