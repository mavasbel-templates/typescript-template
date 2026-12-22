# TypeScript Template

Strict, gated TypeScript starter with a hexagonal architecture: a greeting CLI, a minimal Node HTTP API and two real persistence adapters (Drizzle ORM on SQLite by default, and the official MongoDB driver) behind one `PersistencePort`. Existing store, SQL, object-store, secrets, token and completion ports remain available.

- **Runtime:** Node 26.15.0 pinned in `.nvmrc` (CI reads it). `engines` states `>=22.13` because the runtime uses `node:sqlite` without a flag; versions other than 26.15.0 have not been run against the gates.
- **Stack:** TypeScript 7.1.2, Vitest 5.1.2, Stryker 10.2.0, Drizzle ORM 0.45.4 / Drizzle Kit 0.31.11, MongoDB driver 7.10.1, `node:http` (no web framework dependency).
- **Gates:** 100 % unit coverage over core, ports, application, adapters and persistence; 100 % e2e line/branch/function/statement coverage over `src/**/*.ts`; 100 % mutation score; architecture, lint, typecheck, publint and secrets gates.

## What this template gives you

| Capability | Entry point | Persistence / dependency |
|---|---|---|
| Greeting use cases | `src/application/greetingService.ts` | `PersistencePort` |
| Greeting CLI | `src/index.ts` (`greeting create|get|list`, plus existing commands) | `PersistencePort`, `LocalePort`, `IdPort`, `ClockPort` |
| Greeting HTTP API | `src/adapters/nodeHttpApi.ts`, `src/server.ts` | `GreetingUseCasesPort`, `LocalePort` |
| Drizzle reference adapter | `src/persistence/drizzlePersistence.ts` | `drizzle-orm` on `node:sqlite`, SQL migrations in `drizzle/` |
| Mongo adapter | `src/persistence/mongoPersistence.ts` | official `mongodb` driver; document `_id` and `greetings` collection |
| Test fake | `src/persistence/memoryPersistence.ts` | in-memory map for unit/component tests |
| Prisma and TypeORM recipes | `src/persistence/prismaRecipe.ts`, `src/persistence/typeormRecipe.ts` | tested structural adapters, **not wired**; see Extension recipe |

## Architecture

Classes and modules follow the hexagonal dependency rule: `core` depends on nothing external; `ports` hold interfaces and abstraction types; adapters implement one port each; `composition.ts` is the only wiring root and the only module that reads `process.env`.

![Class: typescript-template ports and adapters](docs/design/2026-12-21-00-13-typescript-template.drawio.svg)

| Node | Path | Rule |
|---|---|---|
| core | `src/core/` (`errors`, `greet`, `greeting`, `i18n`, `keys`, `secret`, `jwt`, `completion`, `messages`) | Pure: imports only core; no I/O, environment or clock |
| ports | `src/ports/` (`persistencePort`, `greetingUseCasesPort`, `httpApiPort`, `idPort`, `localePort`, `storePort`, `secretsPort`, `objectStorePort`, `sqlPort`, `tokenVerifierPort`, `clockPort`, `completionPort`) | Interfaces and abstraction types only; import core/ports only; no ORM or HTTP framework types |
| application | `src/application/greetingService.ts` | Uses `GreetingUseCasesPort` and `PersistencePort`; imports core/ports/application only |
| persistence | `src/persistence/` (`schema`, `greetingMapper`, `drizzlePersistence`, `mongoPersistence`, `memoryPersistence`, `prismaRecipe`, `typeormRecipe`) | Implements `PersistencePort`; ORM/driver imports allowed here; entities map to `GreetingRecord` through `greetingMapper.ts` |
| adapters | `src/adapters/` (`nodeHttpApi`, `randomId`, locale/store/secrets/object/sql/token/completion adapters) | One module per adapter implementing exactly one port; never import another adapter, persistence or application |
| CLI inbound adapter | `src/index.ts` | Parses argv, calls use cases through ports, maps errors to exit codes |
| HTTP entry | `src/server.ts` | Starts the API through `startApi()` in `composition.ts` |
| composition | `src/composition.ts` | Reads the environment, selects lazy adapters, wires `GreetingService` and `NodeHttpApi` |

`npm run arch` (`scripts/check-arch.mjs`) enforces these rules, including that ORM and HTTP framework imports appear only in `src/adapters`, `src/persistence` and `src/composition.ts`; it currently reports `arch check: ok (48 files)`.

Source imports use the `@/` alias (`@/…` → `src/…`); `npm run arch` rejects relative imports in `src/`, `tests/` and `scripts/` (`@tests/` maps to `tests/`). The compiled `dist/` tree is rewritten to relative specifiers by `scripts/rewrite-imports.mjs` during `npm run build`.

## Request and data flow

The sequence diagram below shows the greeting create path through the HTTP adapter and the Drizzle/Mongo choice, including the error return path. The CLI path calls `GreetingService` directly instead of entering through `NodeHttpApi`.

![Sequence: greeting flow through Drizzle or Mongo](docs/design/2026-12-21-00-13-typescript-template-sequence-greeting-flow.drawio.svg)

1. `NodeHttpApi.handle()` parses method/path, validates the JSON body and negotiates `lang` from the explicit body value, `Accept-Language`, configured languages or `en`.
2. `GreetingService.createGreeting()` validates the name, negotiates the message locale, generates the id and timestamp through `IdPort`/`ClockPort`, then calls `PersistencePort.save(record)`.
3. `DrizzlePersistence` applies pending Drizzle migrations on first use, maps `GreetingRecord` to `GreetingRow` and runs an upsert on `greetings`; `MongoPersistence` maps to `GreetingDocument` and runs `replaceOne` with `upsert: true` on `greetings`.
4. Errors are mapped by exit code: exit 1 blank name → HTTP 400; exit 2 invalid input/configuration → 400; exit 3 missing resource or persistence failure → 404 for `error.greeting_missing` and 503 for persistence failures; exit 4 denied → 403; unexpected exceptions → 500 `error.internal`.

## Quickstart

Prerequisites: Node 26.15.0 (`nvm use`) and npm. Docker is required only for the live/e2e Mongo container (`mongo:8.0`).

```sh
nvm use
npm ci
npm run build
PERSISTENCE_BACKEND=memory node dist/bin.js greet --name Ada
# Hello, Ada!
PERSISTENCE_BACKEND=memory node dist/bin.js greet --name Ada --lang es
# ¡Hola, Ada!
PERSISTENCE_BACKEND=memory node dist/bin.js greeting create --name Ada
# {"id":"…","name":"Ada","locale":"en","message":"Hello, Ada!","createdAt":"…"}
PERSISTENCE_BACKEND=memory node dist/bin.js greeting list
# [{"id":"…",...}]
```

With the default Drizzle backend the SQLite file `data/greetings.sqlite` is created (directory must exist) and `drizzle/` migrations are applied automatically on first database use:

```sh
mkdir -p data
node dist/bin.js greeting create --name Ada
node dist/bin.js greeting list
```

### HTTP API

```sh
npm run build
PERSISTENCE_BACKEND=memory API_PORT=8080 node dist/server.js
# listening on http://127.0.0.1:8080
curl -s -X POST http://127.0.0.1:8080/api/greetings \
  -H 'content-type: application/json' -H 'accept-language: es' \
  -d '{"name":"Ada"}'
# {"id":"…","name":"Ada","locale":"es","message":"¡Hola, Ada!","createdAt":"…"}
curl -s http://127.0.0.1:8080/api/greetings
# {"greetings":[...]}
curl -s http://127.0.0.1:8080/api/greetings/<id>
# <record> or {"error":{"code":"error.greeting_missing","message":"greeting not found: <id>"}}
```

Use `PERSISTENCE_BACKEND=mongo MONGO_URL='mongodb://127.0.0.1:27017/?directConnection=true' MONGO_DB=typescript_template` to serve the same API on MongoDB. The API binds loopback `127.0.0.1` only; `--port N` overrides `API_PORT` (default 8080), and an invalid port exits 2.

| Method and path | Success | Error contract |
|---|---|---|
| `POST /api/greetings` body `{name, lang?}` | `201` + `GreetingRecord`, `Location: /api/greetings/{id}` | `400 error.json_malformed`, `error.greeting_invalid`, `error.name_blank`; `503 error.persistence_failed` |
| `GET /api/greetings/{id}` | `200` + `GreetingRecord` | `400 error.id_invalid`; `404 error.greeting_missing`; `503 error.persistence_failed` |
| `GET /api/greetings` | `200 {"greetings": GreetingRecord[]}` | `503 error.persistence_failed` |
| other method/path | — | `405 error.method_not_allowed`; `404 error.not_found` |

All error bodies are `{"error":{"code":"<message key>","message":"<localized text>"}}`. Unknown routes and errors are localized from `Accept-Language` or configured languages.

### CLI commands

| Command | Port used |
|---|---|
| `[greet] --name NAME` | LocalePort |
| `greeting create --name NAME [--lang TAG]`, `greeting get ID`, `greeting list` | GreetingUseCasesPort → PersistencePort, LocalePort, IdPort, ClockPort |
| `store put KEY VALUE`, `store get KEY`, `store delete KEY`, `store list [PREFIX]` | StorePort |
| `secret check NAME` (prints only the masked value) | SecretsPort |
| `object put BUCKET KEY BODY [TYPE]`, `object get BUCKET KEY` | ObjectStorePort |
| `sql exec SQL [PARAM...]`, `sql query SQL [PARAM...]` | SqlPort |
| `token verify TOKEN` (prints claims JSON) | TokenVerifierPort, SecretsPort, ClockPort |
| `complete --prompt TEXT` | CompletionPort |

`--lang TAG` works with every command. Exit codes: 0 success; 1 blank name; 2 bad input (usage, invalid key/bucket, malformed file/JSON/token, missing placeholder, invalid configuration, migration failure); 3 missing resource (key, translation, secret, object, file, store root, database, endpoint, timeout, persistence failure); 4 compliance (denied secret path, rejected token). Messages carry names, paths and line numbers, never a secret value.

### Configuration

Every variable is optional unless marked required; relative paths resolve against the working directory. `.env.example` lists the names.

| Variable | Default | Meaning |
|---|---|---|
| `PERSISTENCE_BACKEND` | `drizzle` | `drizzle`, `mongo` or `memory` |
| `PERSISTENCE_DATABASE` | `data/greetings.sqlite` | SQLite file for the Drizzle backend (its parent directory must exist) |
| `PERSISTENCE_MIGRATIONS` | shipped `drizzle/` | Drizzle migrations directory |
| `MONGO_URL` | required when `PERSISTENCE_BACKEND=mongo` | MongoDB connection string; missing/empty exits 3 |
| `MONGO_DB` | `typescript_template` | MongoDB database name |
| `API_PORT` | `8080` | HTTP API port; `--port` wins; invalid port exits 2 |
| `APP_LOCALE`, then `LC_ALL`, then `LANG` | — | Preferred language; `--lang` wins. `es_MX.UTF-8` → `es-MX`, chain exact → base → `en` |
| `LOCALE_BACKEND`, `LOCALE_DIR` | `file`, shipped `locales/` | `file` or `memory` |
| `STORE_BACKEND`, `STORE_ROOT` | `file`, `data/store` | `file` (root must exist) or `memory` |
| `SECRETS_BACKEND`, `SECRETS_FILE` | `envfile`, `.env` | `envfile` or `vault-shape` (default file `secrets.json`, name `<path>#<key>`) |
| `SECRETS_ALLOWED_PATHS` | empty | Comma list of vault paths; others exit 4 and log `audit event=secret-denied path=<path>` |
| `OBJECT_BACKEND`, `OBJECT_ROOT` | `file`, `data/objects` | `file` or `memory` |
| `SQL_DATABASE` | `:memory:` | SQLite database file for `node:sqlite` |
| `TOKEN_SECRET_NAME` | `TOKEN_SECRET` | HS256 key name in the secrets backend |
| `TOKEN_ISSUER`, `TOKEN_AUDIENCE` | `example-issuer`, `example-audience` | Required `iss` and `aud` |
| `COMPLETION_BACKEND` | `fixture` | `fixture` (`COMPLETION_FIXTURE`, default `fixtures/completions.jsonl`) or `http` |
| `COMPLETION_URL` | required when `COMPLETION_BACKEND=http` | JSON POST `{model, messages, max_tokens}` → `{text, stop_reason, usage}`; missing/empty exits 3 |
| `COMPLETION_TIMEOUT_MS` | required when `COMPLETION_BACKEND=http` | Positive integer milliseconds; missing/empty exits 3, other invalid values exit 2 |
| `COMPLETION_MODEL` | `example-model` | Model name sent in the request body |

## Migrations

Drizzle schema lives in `src/persistence/schema.ts`; generated SQL migrations live in `drizzle/0000_init.sql` with `drizzle/meta/_journal.json`. `DrizzlePersistence` opens the SQLite file, applies every pending Drizzle migration in order through `drizzle-orm/sqlite-proxy/migrator`, records them in `__drizzle_migrations`, and only then serves requests. A fresh database becomes ready on first use; a missing migrations directory fails with exit 2 (`error.migration_failed`), an unreachable database path with exit 3 (`error.database_unreachable`). Schema validation is implicit through the table mapping: every `select`, `insert` and `where` names `greetings(id, name, locale, message, created_at)` and tests inspect the real columns with `pragma_table_info`.

To change the schema:

```sh
# 1. edit src/persistence/schema.ts and src/persistence/greetingMapper.ts
# 2. generate a new SQL migration (writes drizzle/NNNN_*.sql + journal):
npm run migrate
# 3. apply automatically by starting the CLI/API, or verify with the live tier:
npm run test:live
```

Mongo has no SQL migration directory: `MongoPersistence` creates the `greetings` collection implicitly and ensures a `createdAt` index on first connection (`documents.createIndex({ createdAt: 1 })`). Document ids are `_id` strings; rollback means dropping the collection or restoring a prior backup.

## Tests and gates

Scenario IDs `UC-TS-01`, `UC-TS-N1`, `UC-TS-PERSIST-01/N1`, `UC-TS-API-01/N1` and `UC-TS-<PORT>-01/N1` appear in `describe` titles. The shared adapter contract lives in `tests/shared/persistenceContract.ts`; Drizzle, Mongo, and the Prisma/TypeORM recipe fakes run it.

```sh
source ~/.nvm/nvm.sh && nvm use
npm run typecheck              # tsc --noEmit -p tsconfig.json
npm run lint                   # oxlint src tests scripts
npm run arch                   # hexagonal dependency rules + ORM/framework import boundary
npm run publint                # build + package publishability
npm run test:unit              # tests/unit: in process, no I/O; 100 % coverage over core, ports, application, adapters, persistence
npm run test:component         # tests/component: CLI + HTTP API with fakes at every port, including recipe contract tests
npm run test:live              # Docker mongo:8.0 + real SQLite/Drizzle migrations + real Mongo driver contract
npm run test:e2e               # build + real composition root (Drizzle + Mongo + HTTP server) with 100 % coverage over all src/**/*.ts
npm run mutation               # Stryker in a temp copy; 100 % break threshold over core, ports, application, adapters, persistence
bash scripts/check_secrets.sh  # secret and absolute-path scan, 0 findings
npm run readme                 # required sections, relative links and diagram sources/exports
```

Expected current results: `unit` 100 % lines/branches/functions/statements; `e2e` 100 % over all `src/**/*.ts`; `mutation` 100.00 score (killed + timeout, 0 survived, 0 no coverage); `arch check: ok`; `secrets check: ok`; `readme check: ok`. `test:live` and `test:e2e` start a disposable `mongo:8.0` container through `scripts/with-mongo.sh` on an ephemeral loopback port and remove it on exit; both fail rather than skip if the container cannot start. CI (`.github/workflows/ci.yml`) runs on `ubuntu-26.04` and executes every gate above, including `npm run readme`.

Equivalent mutants are marked inline with `// Stryker disable next-line <mutator>: <proof>`.

## Extension recipe

### Add a new persisted feature

1. Add a pure type/validator in `src/core/` if the feature has domain rules.
2. Add an outbound port in `src/ports/` using abstraction types only (never import Drizzle, MongoDB, Prisma or TypeORM there), plus your use-case port and use-case service in `src/application/`.
3. Add an entity/table in `src/persistence/schema.ts` (or document shape), mapping functions in `src/persistence/greetingMapper.ts`, and methods in each adapter implementing the port (`DrizzlePersistence`, `MongoPersistence`, `MemoryPersistence`). Generate migrations with `npm run migrate`.
4. Wire the new port in `src/composition.ts` only. Add CLI subcommands in `src/index.ts` and/or a route in `src/adapters/nodeHttpApi.ts` (framework-neutral `HttpApiPort` request/response types — keep `node:http` inside the adapter).
5. Add unit/component/live/e2e positive and negative cases using the same scenario ID; keep the architecture, coverage and mutation gates at 100 %.

### Prisma recipe (not wired)

**Status:** `src/persistence/prismaRecipe.ts` exists and is covered by unit, component and e2e tests using an in-memory fake delegate. Prisma is **not** installed and **not** wired in `composition.ts`; the recipe below is the verified structural contract, not a claim that Prisma runs in this template.

1. Install (versions checked against the npm registry when this template was prepared; Prisma's `latest` tag was a prerelease, `@prisma/client` stable was 7.10.1, `prisma` stable was 7.10.1 under the `prev` tag):
   ```sh
   npm install @prisma/client@7.10.1
   npm install -D prisma@7.10.1
   ```
2. Create `prisma/schema.prisma` with a SQLite datasource and a `Greeting` model whose fields match `PrismaGreetingRow` (`id String @id`, `name`, `locale`, `message`, `createdAt String`); run `npx prisma migrate dev --name init` and `npx prisma generate`.
3. Wire in `src/composition.ts` (only there): construct `new PrismaClient()` and `new PrismaPersistence(prisma.greeting)`, close `prisma.$disconnect()` in the adapter's `close()` (the recipe's `close()` is a no-op because the injected client owns lifetime; wrap or replace it when wiring).
4. Verify the shared contract against a real database by adding a `persistenceContract("Prisma", …)` call to `tests/live/` wired to your real delegate, then run `npm run test:live`, `npm run test:unit`, `npm run test:component`, `npm run test:e2e`, `npm run arch`, `npm run mutation`.

### TypeORM recipe (not wired)

**Status:** `src/persistence/typeormRecipe.ts` exists and passes the same unit/component/e2e evidence with an in-memory fake repository. TypeORM is **not** installed or wired. Registry check: TypeORM stable was 1.1.4; a SQLite driver (`better-sqlite3` 13.2.0 or `sqlite3`) is additionally required and was not installed.

1. Install:
   ```sh
   npm install typeorm@1.1.4 better-sqlite3@13.2.0
   npm install -D @types/better-sqlite3@9.6.0
   ```
2. Create `src/persistence/typeorm/entities/GreetingEntity.ts` with `@Entity("greetings")` columns `id` (primary), `name`, `locale`, `message`, `createdAt` (`created_at`); add a `DataSource` with SQLite database `data/greetings.sqlite` and `migrations`/`migrationsRun: true` or apply `dataSource.runMigrations()` at startup.
3. Generate the migration with the TypeORM CLI (`npx typeorm migration:generate src/persistence/typeorm/migrations/Init -d src/persistence/typeorm/dataSource.ts`), then wire in `src/composition.ts`: `new TypeOrmPersistence(dataSource.getRepository(GreetingEntity))`; close `dataSource.destroy()` in `close()` when wired.
4. Add `persistenceContract("TypeORM", …)` in `tests/live/` with the real repository and run the same gate list as above.

## Use recommendations

- **Use this template when** you need a small, strictly gated TypeScript service or CLI with explicit ports, real SQL migrations, a second no-SQL persistence option and HTTP API, without a web framework or ORM lock-in in the domain.
- **Do not use it when** you need a full web framework feature set (routing middleware, multipart uploads, sessions), or replica/reporting features beyond this small persistence port; add those as new ports/adapters instead of changing core.
- **Do** keep use cases in `application/`, domain rules in `core/`, and put every ORM, driver or HTTP import in `src/adapters`, `src/persistence` or `src/composition.ts`. Keep secrets in `.env` (gitignored) and never print values.
- **Do** change schema only through `src/persistence/schema.ts` + `npm run migrate`, and verify with fresh-database live/e2e tests; do not use ad-hoc `CREATE TABLE` as the production migration path.
- **Do** use `PERSISTENCE_BACKEND=memory` for CLI/API smoke tests and unit/component tiers; use real SQLite/Drizzle and Mongo in live/e2e tiers.
- **Do** add a negative case for every new route/use case and keep Stryker/coverage at 100 % rather than lowering thresholds.
- **Prisma/TypeORM** are optional recipes; prefer Drizzle or Mongo unless your application already standardizes on Prisma/TypeORM.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `error: database unreachable: ...` (exit 3) | Parent directory of `PERSISTENCE_DATABASE` does not exist | `mkdir -p data` or set an existing path |
| `Error: Can't find meta/_journal.json file` / `error: migration failed` (exit 2) | `PERSISTENCE_MIGRATIONS` points to a directory without Drizzle migrations | Point it at the shipped `drizzle/` or run `npm run migrate` |
| `error: missing configuration: MONGO_URL` (exit 3) | `PERSISTENCE_BACKEND=mongo` without `MONGO_URL` | Export `MONGO_URL`; local container: `docker run --rm -d --name mongo -p 127.0.0.1:27017:27017 mongo:8.0` |
| `error: persistence failed` (exit 3 / HTTP 503) | MongoDB/SQLite connection lost, write rejected or document invalid | Check container/SQLite permissions, retry after reconnect; inspect class name in `vars.reason` |
| `error: config_invalid` (exit 2) for `API_PORT`/`--port` | Port is empty, negative or > 65535 | Pass `0` for an ephemeral port or a valid port number |
| `error: greeting not found` (exit 3 / HTTP 404) | Id does not exist in the selected backend | Create with `greeting create` or verify `PERSISTENCE_BACKEND`/database |
| HTTP 400 `error.json_malformed` / `error.greeting_invalid` / `error.name_blank` | Body is not a JSON object, `name` is not a string, `lang` is not a string, or `name` is blank | Send `{"name":"Ada","lang":"es"}` with a JSON body |
| HTTP 405/404 contract errors | Wrong method or unknown path | Use the routes in the API table; check trailing slash/id |
| `test:live` or `test:e2e` reports `mongo container did not become ready` | Docker is not running or cannot bind loopback | Start Docker; run `docker run --rm mongo:8.0 mongod --version`; rerun `npm run test:live` |
| Architecture gate fails with `ORM and HTTP framework imports belong only in ...` | ORM/framework import leaked into core, ports or application | Move the import into an adapter/persistence module behind a port |
| Mutation gate fails below 100 % | New branch not covered or survivor not equivalent | Add a killing test; only mark a proved equivalent mutant inline with `// Stryker disable next-line ...` |
| `publint` or build fails after changing exports | `dist` is stale or export target missing | Run `npm run build`, then `npm run publint`; keep `src/server.ts` entry in `package.json` `bin` |

## License

Apache-2.0 (see `LICENSE`).

## Diagrams

| File | Kind | Title | Embed |
|---|---|---|---|
| `docs/design/2026-12-21-00-13-typescript-template.drawio` (+ `.svg`) | class | Class: typescript-template ports and adapters | this README |
| `docs/design/2026-12-21-00-13-typescript-template-sequence-greeting-flow.drawio` (+ `.svg`) | sequence | Sequence: greeting flow through Drizzle or Mongo | this README |
