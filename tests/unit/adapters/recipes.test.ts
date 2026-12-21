import { describe, expect, it } from "vitest";
import { PrismaPersistence, type PrismaGreetingDelegate, type PrismaGreetingRow } from "../../../src/persistence/prismaRecipe.js";
import { TypeOrmPersistence, type TypeOrmGreetingEntity, type TypeOrmGreetingRepository } from "../../../src/persistence/typeormRecipe.js";
import type { GreetingRecord } from "../../../src/ports/persistencePort.js";
import { persistenceContract } from "../../shared/persistenceContract.js";

class FakePrismaDelegate implements PrismaGreetingDelegate {
  fail = false;
  readonly rows = new Map<string, PrismaGreetingRow>();

  #guard(): void {
    if (this.fail) {
      throw new Error("prisma failure");
    }
  }

  async findUnique(args: { where: { id: string } }): Promise<PrismaGreetingRow | null> {
    this.#guard();
    return this.rows.get(args.where.id) ?? null;
  }

  async findMany(args: { orderBy: { id: "asc" | "desc" } }): Promise<PrismaGreetingRow[]> {
    this.#guard();
    const sign = args.orderBy.id === "asc" ? 1 : -1;
    return [...this.rows.values()].sort((left, right) => sign * left.id.localeCompare(right.id));
  }

  async upsert(args: {
    where: { id: string };
    create: PrismaGreetingRow;
    update: Omit<PrismaGreetingRow, "id">;
  }): Promise<PrismaGreetingRow> {
    this.#guard();
    const row = this.rows.has(args.where.id) ? { id: args.where.id, ...args.update } : args.create;
    this.rows.set(args.where.id, row);
    return row;
  }
}

class FakeTypeOrmRepository implements TypeOrmGreetingRepository {
  fail = false;
  readonly rows = new Map<string, TypeOrmGreetingEntity>();

  #guard(): void {
    if (this.fail) {
      throw new Error("typeorm failure");
    }
  }

  async save(entity: TypeOrmGreetingEntity): Promise<TypeOrmGreetingEntity> {
    this.#guard();
    this.rows.set(entity.id, entity);
    return entity;
  }

  async findOneBy(where: { id: string }): Promise<TypeOrmGreetingEntity | null> {
    this.#guard();
    return this.rows.get(where.id) ?? null;
  }

  async find(options: { order: { id: "ASC" | "DESC" } }): Promise<TypeOrmGreetingEntity[]> {
    this.#guard();
    const sign = options.order.id === "ASC" ? 1 : -1;
    return [...this.rows.values()].sort((left, right) => sign * left.id.localeCompare(right.id));
  }
}

persistenceContract("PrismaPersistence recipe (fake delegate)", async () => {
  const delegate = new FakePrismaDelegate();
  return { adapter: new PrismaPersistence(delegate), dispose: async () => {} };
});

persistenceContract("TypeOrmPersistence recipe (fake repository)", async () => {
  const repository = new FakeTypeOrmRepository();
  return { adapter: new TypeOrmPersistence(repository), dispose: async () => {} };
});

const record: GreetingRecord = {
  id: "g-1",
  name: "Ada",
  locale: "en",
  message: "Hello, Ada!",
  createdAt: "2026-01-02T03:04:05.000Z",
};

describe("UC-TS-PERSIST-N1 recipe adapters wrap delegate failures", () => {
  it("PrismaPersistence maps save, findById and list failures to exit 3", async () => {
    const delegate = new FakePrismaDelegate();
    const adapter = new PrismaPersistence(delegate);
    delegate.fail = true;
    await expect(adapter.save(record)).rejects.toMatchObject({ exitCode: 3, key: "error.persistence_failed", vars: { reason: "Error" } });
    await expect(adapter.findById("x")).rejects.toMatchObject({ exitCode: 3, key: "error.persistence_failed" });
    await expect(adapter.list()).rejects.toMatchObject({ exitCode: 3, key: "error.persistence_failed" });
    await adapter.close();
  });

  it("TypeOrmPersistence maps save, findById and list failures to exit 3", async () => {
    const repository = new FakeTypeOrmRepository();
    const adapter = new TypeOrmPersistence(repository);
    repository.fail = true;
    await expect(adapter.save(record)).rejects.toMatchObject({ exitCode: 3, key: "error.persistence_failed", vars: { reason: "Error" } });
    await expect(adapter.findById("x")).rejects.toMatchObject({ exitCode: 3, key: "error.persistence_failed" });
    await expect(adapter.list()).rejects.toMatchObject({ exitCode: 3, key: "error.persistence_failed" });
    await adapter.close();
  });
});
