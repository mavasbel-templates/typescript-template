/**
 * MongoPersistence: PersistencePort adapter on the official MongoDB driver.
 * Documents use `_id` for the record id; operations map through greetingMapper.
 */

import { MongoClient, type Collection } from "mongodb";
import { MissingError } from "@/core/errors.js";
import type { GreetingRecord, PersistencePort } from "@/ports/persistencePort.js";
import {
  failureReason,
  fromGreetingDocument,
  toGreetingDocument,
  type GreetingDocument,
} from "@/persistence/greetingMapper.js";

function persistenceError(error: unknown): MissingError {
  return new MissingError("error.persistence_failed", { reason: failureReason(error) });
}

export class MongoPersistence implements PersistencePort {
  readonly #url: string;
  readonly #database: string;
  #client: MongoClient | undefined;
  #connecting: Promise<Collection<GreetingDocument>> | undefined;

  constructor(url: string, database: string) {
    this.#url = url;
    this.#database = database;
  }

  async #connect(): Promise<Collection<GreetingDocument>> {
    const client = new MongoClient(this.#url, { serverSelectionTimeoutMS: 2000 });
    try {
      await client.connect();
      const documents = client.db(this.#database).collection<GreetingDocument>("greetings");
      await documents.createIndex({ createdAt: 1 });
      this.#client = client;
      return documents;
    } catch (error: unknown) {
      await client.close();
      throw persistenceError(error);
    }
  }

  async #ready(): Promise<Collection<GreetingDocument>> {
    this.#connecting ??= this.#connect();
    try {
      return await this.#connecting;
    } catch (error: unknown) {
      this.#connecting = undefined;
      throw error;
    }
  }

  async #run<T>(action: (documents: Collection<GreetingDocument>) => Promise<T>): Promise<T> {
    const documents = await this.#ready();
    try {
      return await action(documents);
    } catch (error: unknown) {
      throw persistenceError(error);
    }
  }

  async save(record: GreetingRecord): Promise<void> {
    await this.#run(async (documents) => {
      await documents.replaceOne({ _id: record.id }, toGreetingDocument(record), { upsert: true });
    });
  }

  async findById(id: string): Promise<GreetingRecord | undefined> {
    return this.#run(async (documents) => {
      const document = await documents.findOne({ _id: id });
      return document === null ? undefined : fromGreetingDocument(document);
    });
  }

  async list(): Promise<GreetingRecord[]> {
    return this.#run(async (documents) => {
      const found = await documents.find().sort({ _id: 1 }).toArray();
      return found.map(fromGreetingDocument);
    });
  }

  async close(): Promise<void> {
    this.#connecting = undefined;
    const client = this.#client;
    this.#client = undefined;
    if (client !== undefined) {
      await client.close();
    }
  }
}
