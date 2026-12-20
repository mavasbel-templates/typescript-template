/**
 * Composition root: the only module that reads the environment. It wires the
 * adapters into the CLI. Each port is built on first use, so a bad setting
 * fails only the command that needs it (inside the CLI's error mapping).
 */

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HmacJwtVerifier } from "./adapters/hmacJwtVerifier.js";
import { EnvFileSecrets } from "./adapters/envFileSecrets.js";
import { FileObjectStore } from "./adapters/fileObjectStore.js";
import { FileStore } from "./adapters/fileStore.js";
import { FixtureCompletion } from "./adapters/fixtureCompletion.js";
import { HttpCompletion } from "./adapters/httpCompletion.js";
import { JsonFileLocale } from "./adapters/jsonFileLocale.js";
import { MemoryLocale } from "./adapters/memoryLocale.js";
import { MemoryObjectStore } from "./adapters/memoryObjectStore.js";
import { MemoryStore } from "./adapters/memoryStore.js";
import { SqliteSql } from "./adapters/sqliteSql.js";
import { SystemClock } from "./adapters/systemClock.js";
import { VaultShapeSecrets } from "./adapters/vaultShapeSecrets.js";
import { BadInputError, MissingError } from "./core/errors.js";
import { EN_MESSAGES, ES_MESSAGES } from "./core/messages.js";
import { run, type Io, type Services } from "./index.js";
import type { CompletionPort } from "./ports/completionPort.js";
import type { LocalePort } from "./ports/localePort.js";
import type { ObjectStorePort } from "./ports/objectStorePort.js";
import type { SecretsPort } from "./ports/secretsPort.js";
import type { StorePort } from "./ports/storePort.js";

export type Env = Readonly<Record<string, string | undefined>>;

const LOCALES_DIR = fileURLToPath(new URL("../locales", import.meta.url));

function lazy<T>(make: () => T): () => T {
  let value: T | undefined;
  return () => (value ??= make());
}

/** Calls the factory named by `env[name]` (or `fallback`); an unknown name → exit 2. */
function choose<T>(env: Env, name: string, fallback: string, factories: Readonly<Record<string, () => T>>): T {
  const value = env[name] ?? fallback;
  const factory = Object.hasOwn(factories, value) ? factories[value] : undefined;
  if (factory === undefined) {
    throw new BadInputError("error.config_invalid", { name, value });
  }
  return factory();
}

function positiveInteger(env: Env, name: string, fallback: string): number {
  const value = env[name] ?? fallback;
  if (!/^[1-9]\d*$/.test(value)) {
    throw new BadInputError("error.config_invalid", { name, value });
  }
  return Number(value);
}

function required(env: Env, name: string): string {
  const value = env[name];
  if (value === undefined || value === "") {
    throw new MissingError("error.missing_config", { name });
  }
  return value;
}

/** Builds the services; relative paths in `env` and the defaults resolve against `cwd`. */
export function compose(env: Env, io: Io, cwd: string): Services {
  const path = (name: string, fallback: string): string => resolve(cwd, env[name] ?? fallback);
  const locale = lazy(() =>
    choose<LocalePort>(env, "LOCALE_BACKEND", "file", {
      file: () => new JsonFileLocale(path("LOCALE_DIR", LOCALES_DIR)),
      memory: () => new MemoryLocale({ en: EN_MESSAGES, es: ES_MESSAGES }),
    }),
  );
  const store = lazy(() =>
    choose<StorePort>(env, "STORE_BACKEND", "file", {
      file: () => new FileStore(path("STORE_ROOT", "data/store")),
      memory: () => new MemoryStore(),
    }),
  );
  const secrets = lazy(() =>
    choose<SecretsPort>(env, "SECRETS_BACKEND", "envfile", {
      envfile: () => new EnvFileSecrets(path("SECRETS_FILE", ".env")),
      "vault-shape": () =>
        new VaultShapeSecrets(
          path("SECRETS_FILE", "secrets.json"),
          (env["SECRETS_ALLOWED_PATHS"] ?? "").split(","),
          (line) => io.err(line),
        ),
    }),
  );
  const objects = lazy(() =>
    choose<ObjectStorePort>(env, "OBJECT_BACKEND", "file", {
      file: () => new FileObjectStore(path("OBJECT_ROOT", "data/objects")),
      memory: () => new MemoryObjectStore(),
    }),
  );
  // Stryker disable next-line StringLiteral: SQLite opens "" as a private temporary database deleted on close, which behaves like ":memory:" for a single command.
  const sql = lazy(() => new SqliteSql(env["SQL_DATABASE"] ?? ":memory:"));
  const tokens = lazy(
    () =>
      new HmacJwtVerifier(
        secrets().get(env["TOKEN_SECRET_NAME"] ?? "TOKEN_SECRET"),
        env["TOKEN_ISSUER"] ?? "example-issuer",
        env["TOKEN_AUDIENCE"] ?? "example-audience",
        new SystemClock(),
      ),
  );
  const completion = lazy(() =>
    choose<CompletionPort>(env, "COMPLETION_BACKEND", "fixture", {
      fixture: () => new FixtureCompletion(path("COMPLETION_FIXTURE", "fixtures/completions.jsonl")),
      http: () =>
        new HttpCompletion(
          required(env, "COMPLETION_URL"),
          positiveInteger(env, "COMPLETION_TIMEOUT_MS", "10000"),
        ),
    }),
  );
  return {
    get locale() {
      return locale();
    },
    languages: [env["APP_LOCALE"], env["LC_ALL"], env["LANG"]].filter((tag): tag is string => tag !== undefined),
    get store() {
      return store();
    },
    get secrets() {
      return secrets();
    },
    get objects() {
      return objects();
    },
    get sql() {
      return sql();
    },
    get tokens() {
      return tokens();
    },
    get completion() {
      return completion();
    },
    model: env["COMPLETION_MODEL"] ?? "example-model",
  };
}

export async function main(argv: readonly string[], env: Env, io: Io, cwd: string): Promise<number> {
  return run(argv, compose(env, io, cwd), io);
}

const consoleIo: Io = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
};

/** Process entry: argv, environment and console of the running process. */
export async function start(): Promise<void> {
  process.exitCode = await main(process.argv.slice(2), process.env, consoleIo, process.cwd());
}
