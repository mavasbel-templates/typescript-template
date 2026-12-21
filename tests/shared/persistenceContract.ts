/**
 * Shared persistence adapter contract: every real PersistencePort adapter
 * (Drizzle and Mongo) runs this suite. An adapter that does not pass may not
 * ship; skipping it fails the live tier.
 */

import { describe, expect, it } from "vitest";
import type { GreetingRecord, PersistencePort } from "../../src/ports/persistencePort.js";

export interface ContractFixture {
  readonly adapter: PersistencePort;
  readonly dispose: () => Promise<void>;
}

const record = (id: string, name = `Name ${id}`): GreetingRecord => ({
  id,
  name,
  locale: "en",
  message: `Hello, ${name}!`,
  createdAt: "2026-01-02T03:04:05.000Z",
});

export function persistenceContract(name: string, make: () => Promise<ContractFixture>): void {
  describe(`UC-TS-PERSIST-01 ${name} adapter contract (live)`, () => {
    it("starts empty, saves, finds by id, replaces and lists ordered by id", async () => {
      const fixture = await make();
      try {
        expect(await fixture.adapter.list()).toEqual([]);
        expect(await fixture.adapter.findById("missing")).toBeUndefined();
        await fixture.adapter.save(record("b", "Bea"));
        await fixture.adapter.save(record("a", "Ada"));
        expect(await fixture.adapter.findById("a")).toEqual(record("a", "Ada"));
        expect(await fixture.adapter.list()).toEqual([record("a", "Ada"), record("b", "Bea")]);
        await fixture.adapter.save(record("a", "Ada Lovelace"));
        expect(await fixture.adapter.findById("a")).toEqual(record("a", "Ada Lovelace"));
        expect(await fixture.adapter.list()).toEqual([record("a", "Ada Lovelace"), record("b", "Bea")]);
      } finally {
        await fixture.dispose();
      }
    });
  });

  describe(`UC-TS-PERSIST-N1 ${name} adapter contract (live)`, () => {
    it("finds nothing for an unknown id and closes idempotently", async () => {
      const fixture = await make();
      expect(await fixture.adapter.findById("absent")).toBeUndefined();
      expect(await fixture.adapter.list()).toEqual([]);
      await fixture.dispose();
      await fixture.dispose();
    });
  });
}
