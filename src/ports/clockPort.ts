/** ClockPort: the current time, injected wherever time is read. */

export interface ClockPort {
  nowSeconds(): number;
}
