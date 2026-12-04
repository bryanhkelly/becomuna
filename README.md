# Becomuna

Greenfield engineering foundation for the Becomuna rebuild. This repository provides the canonical PostgreSQL model and immutable forward migrations, a Fastify HTTP API, one generated OpenAPI contract, a generated TypeScript SDK, and an isolated Brentwood package consumer. It implements the accepted API foundation through programs/enrollment and the integrated WS-03–08 business surfaces (instruction, learning, conferences, communications, commerce, launch) verified through Phase 02. Product screens and reporting remain outside Phases 02–04.

## Current status

| Item                    | State                                                                                                                                                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 02 consolidation  | Accepted at `909cc11` with exact-head [verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087); see [02-EVIDENCE](docs/api/phases/02-EVIDENCE.md).                                                                               |
| Phase 03 cleanup        | Active serial phase, one integration owner; see [03-REPOSITORY-CLEANUP](docs/api/phases/03-REPOSITORY-CLEANUP.md) and [03-EVIDENCE](docs/api/phases/03-EVIDENCE.md). Phase 04 starts only after Phase 03 exits. Reporting (WS-09) and screens are not started. |
| Migrations              | `0001` through `0017-claim-consent-bind` in the manifest; the next unused id is `0018`.                                                                                                                                                                        |
| Primary `becomuna_v1`   | Migrated through `0009` only. `0010`–`0017` are not applied; primary apply awaits explicit owner authorization.                                                                                                                                                |
| Isolated Neon           | Branch `br-odd-paper-bezg6tnb` is migrated through `0017`.                                                                                                                                                                                                     |
| OpenAPI                 | 265 operations at `909cc11`.                                                                                                                                                                                                                                   |
| Source baseline tag     | `api-consolidated-v1.0` stays at `32b8ba0` and is not moved.                                                                                                                                                                                                   |
| Functional baseline tag | `api-functional-baseline-v1.0` is created only after the Phase 03 exact-head gate is green; it is not yet recorded here.                                                                                                                                       |

Parallel WS-03 through WS-08 branch work has ended. Historical workstream directives keep business requirements and scenario IDs but are not start instructions.

## Architecture

- **Database first.** `packages/database` holds the logical model, the deterministic compiler (`schema/compile_schema.py`), generated `schema.sql`, `security.sql`, and immutable forward migrations. The compiler is the only SQL writer.
- **One mutation boundary.** `apps/api` is a Fastify host. Each protected request runs in one transaction as `becomuna_api_runtime`, then `SET LOCAL ROLE becomuna_app`, with the actor taken from the verified session. Repositories call restricted `becomuna_auth` database functions through `apps/api/src/foundation/database.ts`; there is no direct browser or table access.
- **One contract.** OpenAPI is generated from route source into `packages/contracts/openapi/openapi.json`; `packages/sdk` generates types from it and exposes the typed client. Do not hand-edit either artifact.
- **Consumer separation.** Brentwood owns presentation. `apps/web` only proves the retained package consumption.

## Module inventory

Registered in `apps/api/src/app.ts`; operation counts are from the generated OpenAPI document at `909cc11`.

| Module (`apps/api/src/modules`) | Operations | Migrations                                       | Integration evidence at `909cc11`                                                     |
| ------------------------------- | ---------- | ------------------------------------------------ | ------------------------------------------------------------------------------------- |
| foundation health/session       | 2          | `0002`, `0003`                                   | `foundation.test.ts`, `health.test.ts`, smoke                                         |
| `identity`                      | 7          | `0004`, `0005`                                   | `organization-journeys.test.ts`, `reference-workflows.test.ts`                        |
| `organization`                  | 33         | `0004`, `0005`                                   | `organization-journeys.test.ts`                                                       |
| `programs`                      | 38         | `0006`–`0009`, `0016`, `0017`                    | `programs-enrollment.test.ts`, `phase02-closure.test.ts`                              |
| `instruction`                   | 29         | `0014-instruction-delivery`                      | `instruction-delivery.test.ts`                                                        |
| `learning`                      | 35         | `0011-ws04-learning`, `0016` (completion policy) | `learning-journeys.test.ts`, `learning-pagination.test.ts`, `phase02-closure.test.ts` |
| `conferences`                   | 13         | `0013-ws05-conference-lifecycle`                 | `reference-workflows.test.ts` (REF-05, API-E2E-06), `conference-receipt.test.ts`      |
| `sis`                           | 19         | `0013-ws05-conference-lifecycle`                 | `reference-workflows.test.ts` (API-E2E-07)                                            |
| `workspaces`                    | 2          | `0013-ws05-conference-lifecycle`                 | `reference-workflows.test.ts` (API-E2E-15)                                            |
| `communications`                | 8          | `0012-communications`                            | Notification feed and booking intent in API-E2E-06; policy and audience unit tests    |
| `crm`                           | 4          | `0012-communications`                            | Registered; no committed HTTP assertion                                               |
| `surveys`                       | 9          | `0012-communications`                            | Registered; no committed HTTP assertion                                               |
| `commerce`                      | 27         | `0010-commerce`, `0016`, `0017`                  | `commerce-lifecycle.test.ts` (API-E2E-10), `phase02-closure.test.ts`                  |
| `launch`                        | 39         | `0015-ws06-launch`                               | `launch-workflows.test.ts` (API-E2E-08)                                               |

Registered is not the same as executed: campaign, CRM and survey operations, a few reads and benefit operations have no direct HTTP assertion yet. The per-workstream matrices in `docs/api/workstreams/` and [docs/capabilities/registry.csv](docs/capabilities/registry.csv) record status per capability.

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

## Canonical database

- Forward migrations live in `packages/database/schema/forward` and are listed with model and schema hashes in `packages/database/schema/migrations/manifest.json`. Applied artifacts are immutable; add a new id (next is `0018`) rather than editing one.
- Hashes, grants and environment history are in [PROVENANCE.md](packages/database/PROVENANCE.md) and [API-HANDOFF.md](packages/database/docs/API-HANDOFF.md).
- The retained database scenarios (16 files and four concurrency races) and fresh/upgrade/compiled migration equivalence run on disposable PostgreSQL 18.
- WS-00 owns migration allocation and application to primary. Verify on an approved isolated target first, then use `npm run db:migrate` with `BECOMUNA_ALLOW_DATABASE_MIGRATION=1`. Never reset primary or rotate shared credentials as routine work.

## Package boundaries

- `apps/api`: HTTP host and composition root for the modules above.
- `apps/web`: isolated build-time consumer proving the Brentwood package contract; it is not an application screen.
- `packages/database`: one canonical model, compiler, SQL, immutable forward migrations and verification evidence.
- `packages/contracts`: the canonical generated OpenAPI artifact.
- `packages/sdk`: TypeScript types generated from OpenAPI plus the typed HTTP client.

## Verification

`npm run check` runs lint, format, typecheck, architecture, foundation registry, `db:verify`, build (with contract and SDK drift checks), unit tests and smoke. The repository workflow (`.github/workflows/ci.yml`) additionally runs `db:apply`, `db:scenarios`, a migration apply, `db:migration-equivalence`, `test:integration`, `architecture:check` and `foundation:accept` against a PostgreSQL 18 service. Integration tests need `BECOMUNA_DISPOSABLE=1`, an approved `BECOMUNA_ADMIN_URL`, and databases named `becomuna_test_*`; they refuse other targets. Exact-head CI is the release gate, and CI status is recorded per phase in the evidence files rather than in this README.

## Environment limits

- Primary `becomuna_v1` has not received `0010`–`0017`; functional acceptance rests on disposable PostgreSQL, CI and isolated Neon evidence, with the primary deferral approved by the owner for Phase 03.
- No live Neon HTTP replay of the later journeys is recorded.
- Live identity-provider credentials, provider message transport and receipts, real charges and payouts, Brentwood owner signoff and whole-system design lock remain open. The test issuer uses the production verifier and is not a production issuer.
- Canonical database checks are green in root CI; this is not a production-readiness claim. See [SETUP-READINESS.md](docs/setup/SETUP-READINESS.md).

## Active serial phases

1. [Phase 02](docs/api/phases/02-CONSOLIDATION.md): accepted.
2. [Phase 03](docs/api/phases/03-REPOSITORY-CLEANUP.md): active.
3. [Phase 04](docs/api/phases/04-COMPONENT-ALIGNMENT.md): not started.
4. Reporting (WS-09), application consumption and Brentwood screens: later, separately authorized.

Serial directives live in [docs/api/phases/](docs/api/phases/README.md).
