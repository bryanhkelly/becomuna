# Becomuna

Greenfield engineering foundation for the Becomuna rebuild. This repository provides the canonical PostgreSQL model and immutable forward migrations, a Fastify HTTP API, one generated OpenAPI contract, a generated TypeScript SDK, and an isolated Brentwood package consumer. It implements the accepted API foundation through programs/enrollment and the integrated WS-03–08 business surfaces (instruction, learning, conferences, communications, commerce, launch) verified through Phase 02. Product screens and reporting remain outside Phases 02–04.

## Current status

- **Phase 02** functional consolidation is accepted at `909cc11` ([verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087)), including migrations `0016-phase02-closure` and `0017-claim-consent-bind`.
- **Phase 03** repository cleanup and functional baseline is the active serial phase (`docs/api/phases/`).
- **Primary Neon** database `becomuna_v1` is migrated through `0009` only. Migrations `0010`–`0017` are verified on disposable PostgreSQL and isolated Neon branch `br-odd-paper-bezg6tnb`; primary apply awaits explicit owner authorization.
- Source baseline tag `api-consolidated-v1.0` points at `32b8ba0`. The Phase 03 functional baseline tag is `api-functional-baseline-v1.0` once exact-head verification is green.

Parallel WS-03–08 branch work has ended. One integration owner executes serial phases; historical workstream directives keep business requirements and are not parallel start instructions.

## Prerequisites

- Node 24.22.1 and npm 11.19.1
- Python 3.11.18
- PostgreSQL 18 client and a disposable PostgreSQL 18 instance for catalog/scenario checks

Node, npm, and Python versions are pinned in [.nvmrc](.nvmrc), [package.json](package.json), and [.python-version](.python-version). No live third-party credential is needed for installation or ordinary code checks.

## Fresh-clone setup

```sh
npm ci --no-audit --no-fund
npm run check
```

`npm ci` consumes the committed lockfile and installs the access-controlled Brentwood candidate from its retained, checksum-verified tarball. It does not clone or copy Brentwood source.

Copy [.env.example](.env.example) to `.env` only when runtime configuration is needed. The API loads typed process configuration and never requires database credentials for the setup health endpoints.

## Commands

| Command                                          | Purpose                                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `npm run build`                                  | Build the API, verify OpenAPI/SDK artifacts, then build the SDK and package consumer |
| `npm run typecheck`                              | Strictly typecheck the API, SDK, and consumer                                        |
| `npm run lint`                                   | Lint TypeScript and JavaScript with type-aware rules                                 |
| `npm run format`                                 | Check formatting                                                                     |
| `npm test`                                       | Run workspace unit tests                                                             |
| `npm run test:integration`                       | Authenticated SDK journeys with disposable DB (`BECOMUNA_DISPOSABLE=1`)              |
| `npm run smoke`                                  | Start the built host and call it through the generated SDK                           |
| `npm run db:verify`                              | Recompile the logical model and check generated SQL drift                            |
| `npm run db:apply`                               | Apply and catalog-verify the schema on an explicitly disposable database             |
| `npm run db:scenarios`                           | Replay registered database scenarios on a disposable database                        |
| `npm run db:seed`                                | Load the deterministic synthetic ecosystem into the configured disposable database   |
| `npm run db:migrate`                             | Apply append-only forward migrations after explicit two-variable target confirmation |
| `npm run db:migration-equivalence`               | Fresh install, historical upgrade, and compiled catalog match                        |
| `npm run contracts:generate` / `contracts:check` | Regenerate or drift-check the code-first OpenAPI document                            |
| `npm run sdk:generate` / `sdk:check`             | Regenerate or drift-check SDK types from OpenAPI                                     |
| `npm run architecture:check`                     | Enforce module and foundation architecture rules                                     |
| `npm run foundation:accept`                      | Foundation registry and operation-access acceptance                                  |

Database commands use libpq variables documented in [.env.example](.env.example). `db:migrate` additionally requires `MIGRATION_DATABASE_URL` and `BECOMUNA_ALLOW_DATABASE_MIGRATION=1`; the operator remains responsible for verifying the target is approved and isolated. The command uses real forward migrations and never provides destructive rollback.

## Package boundaries

- `apps/api`: HTTP host and composition root. Modules: identity, organizations, programs, instruction, learning, conferences, communications (CRM/surveys as registered), commerce, launch, plus foundation health/session routes.
- `apps/web`: isolated build-time consumer proving the Brentwood package contract; it is not an application screen.
- `packages/database`: one canonical model, compiler, SQL, immutable forward migrations (`0001`–`0017` in manifest), and verification evidence.
- `packages/contracts`: the canonical generated OpenAPI artifact (265 operations at Phase 02 acceptance).
- `packages/sdk`: TypeScript types generated from OpenAPI plus the typed HTTP client.

## Reproducibility and readiness

See [SETUP-READINESS.md](docs/setup/SETUP-READINESS.md) for gate status and blockers. Canonical database checks are green in root CI; that is not a production-readiness claim. Live identity-provider credentials, provider message transport, Brentwood owner signoff, primary advancement of `0010`–`0017`, and whole-system design lock remain open. Serial phase directives live under [docs/api/phases/](docs/api/phases/README.md).
