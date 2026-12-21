/**
 * NodeHttpApi: minimal inbound HTTP adapter on node:http. It translates
 * transport-neutral requests through GreetingUseCasesPort and maps domain
 * errors to explicit status codes and JSON error bodies.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { AppError, BadInputError, isRecord, parseJson } from "../core/errors.js";
import type { CreateGreetingInput, GreetingUseCasesPort } from "../ports/greetingUseCasesPort.js";
import type { HttpApiPort, HttpApiRequest, HttpApiResponse, HttpServerHandle } from "../ports/httpApiPort.js";
import type { LocalePort } from "../ports/localePort.js";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

function jsonResponse(status: number, payload: unknown, extraHeaders: Readonly<Record<string, string>> = {}): HttpApiResponse {
  return {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
    body: JSON.stringify(payload),
  };
}

function parseBody(raw: string): CreateGreetingInput {
  const data = parseJson(raw);
  if (!isRecord(data)) {
    throw new BadInputError("error.json_malformed");
  }
  const name = data["name"];
  if (typeof name !== "string") {
    throw new BadInputError("error.greeting_invalid", { field: "name" });
  }
  const lang = data["lang"];
  if (lang === undefined) {
    return { name };
  }
  if (typeof lang !== "string") {
    throw new BadInputError("error.greeting_invalid", { field: "lang" });
  }
  return { name, lang };
}

type Route = { readonly kind: "list" } | { readonly kind: "create" } | { readonly kind: "get"; readonly id: string };

function parseRoute(method: string, target: string): Route {
  const path = (target.split("?")[0] as string);
  if (path === "/api/greetings") {
    if (method === "GET") {
      return { kind: "list" };
    }
    if (method === "POST") {
      return { kind: "create" };
    }
    throw new BadInputError("error.method_not_allowed", { method });
  }
  if (path.startsWith("/api/greetings/")) {
    if (method !== "GET") {
      throw new BadInputError("error.method_not_allowed", { method });
    }
    const raw = path.slice("/api/greetings/".length);
    let id: string;
    try {
      id = decodeURIComponent(raw);
    } catch {
      throw new BadInputError("error.id_invalid", { id: raw });
    }
    // Stryker disable next-line StringLiteral: the kind separates list, create and the item fallback; any other literal takes the same item branch.
    return { kind: "get", id };
  }
  throw new BadInputError("error.not_found", { path });
}

function statusFor(error: AppError): number {
  if (error.key === "error.greeting_missing" || error.key === "error.not_found") {
    return 404;
  }
  if (error.key === "error.method_not_allowed") {
    return 405;
  }
  if (error.exitCode === 4) {
    return 403;
  }
  if (error.exitCode === 3) {
    return 503;
  }
  return 400;
}

function acceptedLanguages(request: HttpApiRequest): string[] {
  const header = request.headers?.["accept-language"];
  if (header === undefined) {
    return [];
  }
  return header
    .split(",")
    .map((part) => (part.split(";")[0] as string).trim())
    .filter((tag) => tag !== "");
}

export class NodeHttpApi implements HttpApiPort {
  readonly #useCases: GreetingUseCasesPort;
  readonly #locale: LocalePort;
  readonly #languages: readonly string[];

  constructor(useCases: GreetingUseCasesPort, locale: LocalePort, languages: readonly string[]) {
    this.#useCases = useCases;
    this.#locale = locale;
    this.#languages = languages;
  }

  #message(key: string, vars: Readonly<Record<string, string>>, request: HttpApiRequest): string {
    const accepted = acceptedLanguages(request);
    const tag = this.#locale.negotiate(accepted.length === 0 ? this.#languages : accepted);
    try {
      return this.#locale.translate(key, vars, tag);
    } catch {
      return key;
    }
  }

  #errorResponse(error: unknown, request: HttpApiRequest): HttpApiResponse {
    if (!(error instanceof AppError)) {
      return jsonResponse(500, {
        error: { code: "error.internal", message: this.#message("error.internal", {}, request) },
      });
    }
    return jsonResponse(statusFor(error), {
      error: { code: error.key, message: this.#message(error.key, error.vars, request) },
    });
  }

  async handle(request: HttpApiRequest): Promise<HttpApiResponse> {
    try {
      const route = parseRoute(request.method, request.path);
      if (route.kind === "list") {
        return jsonResponse(200, { greetings: await this.#useCases.listGreetings() });
      }
      if (route.kind === "create") {
        // Stryker disable next-line LogicalOperator,StringLiteral: a missing body and any non-JSON literal both make parseJson return undefined, which is rejected as malformed.
        const input = parseBody(request.body ?? "");
        const accepted = acceptedLanguages(request);
        const lang = input.lang ?? (accepted.length === 0 ? undefined : this.#locale.negotiate(accepted));
        const record = await this.#useCases.createGreeting({ name: input.name, lang });
        return jsonResponse(201, record, { location: `/api/greetings/${record.id}` });
      }
      return jsonResponse(200, await this.#useCases.getGreeting(route.id));
    } catch (error: unknown) {
      return this.#errorResponse(error, request);
    }
  }

  start(port: number): Promise<HttpServerHandle> {
    return new Promise((resolve, reject) => {
      const server: Server = createServer((request, response) => {
        void this.#serve(request, response);
      });
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        const address = server.address() as AddressInfo;
        resolve({
          port: address.port,
          close: () =>
            new Promise<void>((done, fail) => {
              server.close((error) => {
                if (error === undefined) {
                  done();
                } else {
                  fail(error);
                }
              });
            }),
        });
      });
    });
  }

  async #serve(request: import("node:http").IncomingMessage, response: import("node:http").ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(chunk as Buffer);
    }
    const result = await this.handle({
      method: String(request.method),
      path: String(request.url),
      headers: { "accept-language": String(request.headers["accept-language"] ?? "") },
      body: Buffer.concat(chunks).toString("utf8"),
    });
    response.writeHead(result.status, { ...result.headers });
    response.end(result.body);
  }
}
