/**
 * CLI inbound adapter: parses argv, calls the core through the ports and maps
 * errors to exit codes (0 ok, 1 blank name, 2 bad input, 3 missing, 4 denied).
 */

import { AppError, BadInputError, MissingError, type Vars } from "@/core/errors.js";
import { greet } from "@/core/greet.js";
import { DEFAULT_TAG } from "@/core/i18n.js";
import type { CompletionPort } from "@/ports/completionPort.js";
import type { GreetingUseCasesPort } from "@/ports/greetingUseCasesPort.js";
import type { LocalePort } from "@/ports/localePort.js";
import type { ObjectStorePort } from "@/ports/objectStorePort.js";
import type { SecretsPort } from "@/ports/secretsPort.js";
import type { SqlPort } from "@/ports/sqlPort.js";
import type { StorePort } from "@/ports/storePort.js";
import type { TokenVerifierPort } from "@/ports/tokenVerifierPort.js";

export interface Io {
  out(line: string): void;
  err(line: string): void;
}

/** The ports this adapter needs; the composition root provides them. */
export interface Services {
  readonly locale: LocalePort;
  /** Accepted language tags from the environment, most preferred first. */
  readonly languages: readonly string[];
  readonly store: StorePort;
  readonly secrets: SecretsPort;
  readonly objects: ObjectStorePort;
  readonly sql: SqlPort;
  readonly tokens: TokenVerifierPort;
  readonly completion: CompletionPort;
  readonly greetings: GreetingUseCasesPort;
  readonly model: string;
}

type Translate = (key: string, vars?: Vars) => string;

const MAX_TOKENS = 256;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function flag(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

function withoutFlag(args: readonly string[], name: string): string[] {
  const index = args.indexOf(name);
  return index === -1 ? [...args] : [...args.slice(0, index), ...args.slice(index + 2)];
}

function usage(): BadInputError {
  return new BadInputError("error.usage");
}

function greetCommand(args: readonly string[], t: Translate): string[] {
  const name = flag(args, "--name");
  if (name === undefined) {
    throw new BadInputError("error.name_missing");
  }
  return [greet(name, t)];
}

function storeCommand([action, ...rest]: readonly string[], store: StorePort, t: Translate): string[] {
  const key = rest[0] as string;
  if (action === "put" && rest.length === 2) {
    store.put(key, encoder.encode(rest[1]));
    return [t("store.stored", { key })];
  }
  if (action === "get" && rest.length === 1) {
    const value = store.get(key);
    if (value === undefined) {
      throw new MissingError("error.key_missing", { key });
    }
    return [decoder.decode(value)];
  }
  if (action === "delete" && rest.length === 1) {
    if (!store.delete(key)) {
      throw new MissingError("error.key_missing", { key });
    }
    return [t("store.deleted", { key })];
  }
  if (action === "list" && rest.length < 2) {
    return store.list(rest[0] ?? "");
  }
  throw usage();
}

function secretCommand([action, name, ...extra]: readonly string[], secrets: SecretsPort, t: Translate): string[] {
  if (action !== "check" || name === undefined || extra.length > 0) {
    throw usage();
  }
  return [t("secret.masked", { name, value: String(secrets.get(name)) })];
}

function objectCommand([action, ...rest]: readonly string[], objects: ObjectStorePort, t: Translate): string[] {
  const [bucket, key] = rest as [string, string];
  if (action === "put" && (rest.length === 3 || rest.length === 4)) {
    return [objects.putObject(bucket, key, encoder.encode(rest[2]), rest[3] ?? "text/plain")];
  }
  if (action === "get" && rest.length === 2) {
    const object = objects.getObject(bucket, key);
    return [t("object.meta", { contentType: object.contentType, etag: object.etag }), decoder.decode(object.body)];
  }
  throw usage();
}

function sqlCommand([action, sql, ...params]: readonly string[], database: SqlPort): string[] {
  if (sql === undefined) {
    throw usage();
  }
  if (action === "exec") {
    return [String(database.execute(sql, params))];
  }
  if (action === "query") {
    return [JSON.stringify(database.query(sql, params))];
  }
  throw usage();
}

function tokenCommand(args: readonly string[], services: Services): string[] {
  if (args.length !== 2 || args[0] !== "verify") {
    throw usage();
  }
  return [JSON.stringify(services.tokens.verify(args[1] as string))];
}

async function completeCommand(args: readonly string[], services: Services): Promise<string[]> {
  const prompt = flag(args, "--prompt");
  if (prompt === undefined) {
    throw usage();
  }
  const response = await services.completion.complete({
    model: services.model,
    messages: [{ role: "user", content: prompt }],
    maxTokens: MAX_TOKENS,
  });
  return [response.text];
}

async function greetingCommand(args: readonly string[], services: Services, tag: string): Promise<string[]> {
  const [action, ...rest] = args;
  if (action === "create") {
    const name = flag(rest, "--name");
    if (name === undefined) {
      throw new BadInputError("error.name_missing");
    }
    if (withoutFlag(rest, "--name").length > 0) {
      throw usage();
    }
    return [JSON.stringify(await services.greetings.createGreeting({ name, lang: tag }))];
  }
  if (action === "get" && rest.length === 1) {
    return [JSON.stringify(await services.greetings.getGreeting(rest[0] as string))];
  }
  if (action === "list" && rest.length === 0) {
    return [JSON.stringify(await services.greetings.listGreetings())];
  }
  throw usage();
}

async function dispatch(args: string[], services: Services, t: Translate, tag: string): Promise<string[]> {
  const [command, ...rest] = args;
  switch (command) {
    case "greeting":
      return greetingCommand(rest, services, tag);
    case "store":
      return storeCommand(rest, services.store, t);
    case "secret":
      return secretCommand(rest, services.secrets, t);
    case "object":
      return objectCommand(rest, services.objects, t);
    case "sql":
      return sqlCommand(rest, services.sql);
    case "token":
      return tokenCommand(rest, services);
    case "complete":
      return completeCommand(rest, services);
    default:
      // `greet --name N` and the gen-1 form `--name N` both land here.
      return greetCommand(args, t);
  }
}

/** Runs one command; returns the exit code. Unexpected errors propagate. */
export async function run(argv: readonly string[], services: Services, io: Io): Promise<number> {
  let tag = DEFAULT_TAG;
  const t: Translate = (key, vars = {}) => services.locale.translate(key, vars, tag);
  try {
    const lang = flag(argv, "--lang");
    tag = services.locale.negotiate(lang === undefined ? services.languages : [lang, ...services.languages]);
    for (const line of await dispatch(withoutFlag(argv, "--lang"), services, t, tag)) {
      io.out(line);
    }
    return 0;
  } catch (error: unknown) {
    if (!(error instanceof AppError)) {
      throw error;
    }
    io.err(`error: ${describe(error, t)}`);
    return error.exitCode;
  }
}

/** The translated message, or the bare key when the translation itself fails. */
function describe(error: AppError, t: Translate): string {
  try {
    return t(error.key, error.vars);
  } catch {
    return error.key;
  }
}
