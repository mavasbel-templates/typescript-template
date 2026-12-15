/** SystemClock: wall-clock time in whole seconds. */

import type { ClockPort } from "../ports/clockPort.js";

export class SystemClock implements ClockPort {
  nowSeconds(): number {
    return Math.floor(Date.now() / 1000);
  }
}
