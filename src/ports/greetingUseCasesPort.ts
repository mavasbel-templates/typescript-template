/** GreetingUseCasesPort: framework-neutral inbound boundary for greeting operations. */

import type { GreetingRecord } from "@/ports/persistencePort.js";

export interface CreateGreetingInput {
  readonly name: string;
  readonly lang?: string | undefined;
}

export interface GreetingUseCasesPort {
  createGreeting(input: CreateGreetingInput): Promise<GreetingRecord>;
  getGreeting(id: string): Promise<GreetingRecord>;
  /** Every greeting ordered by id ascending. */
  listGreetings(): Promise<GreetingRecord[]>;
}
