# TypeScript Template

Strict, gated TypeScript CLI starter in hexagonal layout; Node built-ins only at runtime.

Node: the gates are verified on Node 26.15.0, pinned in `.nvmrc` (CI reads it). `engines` states
`>=22.13` because the runtime relies on `node:sqlite` without a flag, which Node documents from
22.13.0; versions other than 26.15.0 have not been run against the gates.

## Quickstart

```sh
npm ci
npm run build
node dist/bin.js --name Ada                  # Hello, Ada!
node dist/bin.js greet --name Ada --lang es  # ¡Hola, Ada!
node dist/bin.js sql query "select ? as v" 1
node dist/bin.js complete --prompt hello     # answered from fixtures/completions.jsonl
```

## Commands

| Command | Port used |
|---|---|
| `[greet] --name NAME` | LocalePort |
| `store put KEY VALUE`, `store get KEY`, `store delete KEY`, `store list [PREFIX]` | StorePort |
| `secret check NAME` (prints the masked value only) | SecretsPort |
| `object put BUCKET KEY BODY [TYPE]`, `object get BUCKET KEY` | ObjectStorePort |
| `sql exec SQL [PARAM...]`, `sql query SQL [PARAM...]` | SqlPort |
| `token verify TOKEN` (prints the claims as JSON) | TokenVerifierPort, SecretsPort, ClockPort |
| `complete --prompt TEXT` | CompletionPort |

`--lang TAG` works with every command. Exit codes: 0 success, 1 blank name, 2 bad input
(usage, invalid key or bucket, malformed file, JSON or token, missing placeholder, invalid
configuration), 3 missing resource (key, translation, secret, object, file, store root,
database, endpoint, timeout), 4 compliance (denied secret path, rejected token). Error
messages carry names, paths and line numbers, never a secret value.

## Configuration

Every variable is optional unless a row marks it required; relative paths resolve against the working directory.
`.env.example` lists the names.

| Variable | Default | Meaning |
|---|---|---|
| `APP_LOCALE`, then `LC_ALL`, then `LANG` | — | Preferred language; `--lang` wins. `es_MX.UTF-8` → `es-MX`, chain exact → base → `en` |
| `LOCALE_BACKEND` | `file` | `file` (`LOCALE_DIR`, default the shipped `locales/`) or `memory` (embedded bundles) |
| `STORE_BACKEND`, `STORE_ROOT` | `file`, `data/store` | `file` (root must exist) or `memory` |
| `SECRETS_BACKEND`, `SECRETS_FILE` | `envfile`, `.env` | `envfile` or `vault-shape` (default file `secrets.json`, KV-v2 read-response shape, name `<path>#<key>`) |
| `SECRETS_ALLOWED_PATHS` | empty | Comma list of vault paths; any other path exits 4 and writes `audit event=secret-denied path=<path>` to stderr |
| `OBJECT_BACKEND`, `OBJECT_ROOT` | `file`, `data/objects` | `file` (content type in `<key>.meta.json`) or `memory` |
| `SQL_DATABASE` | `:memory:` | SQLite database file for `node:sqlite` |
| `TOKEN_SECRET_NAME` | `TOKEN_SECRET` | Name of the HS256 key in the secrets backend |
| `TOKEN_ISSUER`, `TOKEN_AUDIENCE` | `example-issuer`, `example-audience` | Required `iss` and `aud` |
| `COMPLETION_BACKEND` | `fixture` | `fixture` (`COMPLETION_FIXTURE`, default `fixtures/completions.jsonl`) or `http` |
| `COMPLETION_URL` | required when `COMPLETION_BACKEND=http` | Generic JSON POST `{model, messages, max_tokens}` → `{text, stop_reason, usage}`; missing or empty exits 3 |
| `COMPLETION_TIMEOUT_MS` | required when `COMPLETION_BACKEND=http` | Positive integer timeout in milliseconds, no default; missing or empty exits 3, any other non-positive-integer value exits 2 |
| `COMPLETION_MODEL` | `example-model` | Model name sent in the request body |

## Architecture

| Node | Path | Rule |
|---|---|---|
| core | `src/core/` (`errors`, `greet`, `i18n`, `keys`, `secret`, `jwt`, `completion`, `messages`) | Pure: imports only core, no I/O, no environment, no clock |
| ports | `src/ports/` (`localePort`, `storePort`, `secretsPort`, `objectStorePort`, `sqlPort`, `tokenVerifierPort`, `clockPort`, `completionPort`) | Interfaces only; import core types only |
| adapters | `src/adapters/` (`jsonFileLocale`, `memoryLocale`, `fileStore`, `memoryStore`, `envFileSecrets`, `vaultShapeSecrets`, `fileObjectStore`, `memoryObjectStore`, `sqliteSql`, `hmacJwtVerifier`, `systemClock`, `fixtureCompletion`, `httpCompletion`) | One module per adapter, each implementing exactly one port; never import another adapter |
| CLI inbound adapter | `src/index.ts` | Parses argv, calls the core through the ports, maps errors to exit codes |
| composition | `src/composition.ts` | The only module that reads the environment; wires adapters lazily |
| entry | `src/bin.ts` | Executable: runs `start()` |

`npm run arch` (`scripts/check-arch.mjs`) enforces the rules in the table.

## Tests

One command per tier; scenario IDs `UC-TS-01`, `UC-TS-N1` and `UC-TS-<PORT>-01` / `UC-TS-<PORT>-N1`
(PORT ∈ I18N, STORE, SECRETS, OBJ, SQL, TOKEN, LLM) appear in the `describe` titles.

```sh
npm run test:unit       # tests/unit: in process, no I/O; 100 % coverage over core, ports and adapters
npm run test:component  # tests/component: the CLI with fakes at every port
npm run test:live       # tests/live: real file system, node:sqlite file, local node:http server, system clock
npm run test:e2e        # tests/e2e: builds, then the real composition root + a subprocess smoke; 100 % lines, branches, functions and statements over all src/**/*.ts, including src/composition.ts, src/index.ts and src/bin.ts
```

## Gates

```sh
npm run typecheck              # tsc --noEmit
npm run lint                   # oxlint src tests scripts
npm run arch                   # hexagonal dependency rules
npm run publint                # build + package publishability
npm run test:unit              # coverage thresholds 100 % (vitest.unit.config.ts)
npm run test:component
npm run test:live
npm run test:e2e               # coverage thresholds 100 % (vitest.e2e.config.ts)
npm run mutation               # Stryker, unit+component tests kill mutants in core, ports and adapters, break 100 (stryker.config.json)
# The mutation run works in a disposable copy under the OS temp directory (scripts/mutation.mjs),
# so it leaves no files in the project.
bash scripts/check_secrets.sh  # secret and absolute-path scan, 0 findings
```

The mutation gate mutates core, ports and adapters and the unit and component suites together
kill the mutants. The e2e tier is not mutated; its coverage gate is 100 % lines, branches,
functions and statements over all `src/**/*.ts`, including `src/composition.ts`, `src/index.ts`
and `src/bin.ts`.

Equivalent mutants are marked inline with `// Stryker disable next-line <mutator>: <proof>`.
