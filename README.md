# TypeScript Template

Strict, gated TypeScript starter (Node 22+).

## Quickstart

```sh
npm ci
npm run build
node dist/index.js --name Ada
```

## Gates

```sh
npm run typecheck   # tsc --noEmit
npm run lint        # oxlint
npm run test
npm run mutation  # Stryker, 100% break threshold        # vitest run --coverage (100% enforced)
npm run publint     # package publishability
bash scripts/check_secrets.sh
```

## Architecture nodes

- `ts-core` → `src/core.ts` (pure domain, no external import)
- `ts-port` → `src/port.ts` (entry contract)
- `ts-adapter` + `ts-composition` → `src/index.ts` (concrete entry + single wiring module)
