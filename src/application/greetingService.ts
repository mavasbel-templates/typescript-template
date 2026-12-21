/**
 * GreetingService: the framework-neutral implementation of the greeting
 * use cases. It depends only on core and ports.
 */

import { MissingError } from "../core/errors.js";
import { validateGreetingId } from "../core/greeting.js";
import { greet } from "../core/greet.js";
import type { ClockPort } from "../ports/clockPort.js";
import type { CreateGreetingInput, GreetingUseCasesPort } from "../ports/greetingUseCasesPort.js";
import type { IdPort } from "../ports/idPort.js";
import type { LocalePort } from "../ports/localePort.js";
import type { GreetingRecord, PersistencePort } from "../ports/persistencePort.js";

export interface GreetingServiceDeps {
  readonly persistence: PersistencePort;
  readonly locale: LocalePort;
  readonly ids: IdPort;
  readonly clock: ClockPort;
  /** Accepted language tags from the environment, most preferred first. */
  readonly languages: readonly string[];
}

export class GreetingService implements GreetingUseCasesPort {
  readonly #deps: GreetingServiceDeps;

  constructor(deps: GreetingServiceDeps) {
    this.#deps = deps;
  }

  async createGreeting(input: CreateGreetingInput): Promise<GreetingRecord> {
    const { locale, languages, ids, clock, persistence } = this.#deps;
    const accepted = input.lang === undefined ? languages : [input.lang, ...languages];
    const tag = locale.negotiate(accepted);
    const message = greet(input.name, (key, vars) => locale.translate(key, vars, tag));
    const createdAt = new Date(clock.nowSeconds() * 1000).toISOString();
    const record: GreetingRecord = {
      id: ids.newId(),
      name: input.name.trim(),
      locale: tag,
      message,
      createdAt,
    };
    await persistence.save(record);
    return record;
  }

  async getGreeting(id: string): Promise<GreetingRecord> {
    const valid = validateGreetingId(id);
    const record = await this.#deps.persistence.findById(valid);
    if (record === undefined) {
      throw new MissingError("error.greeting_missing", { id: valid });
    }
    return record;
  }

  async listGreetings(): Promise<GreetingRecord[]> {
    return this.#deps.persistence.list();
  }
}
