# Becomuna

Greenfield engineering foundation for the Becomuna rebuild. This repository currently provides the database candidate, an API transport baseline, one generated OpenAPI contract, a generated TypeScript SDK, and an isolated Brentwood package consumer. It implements the accepted API foundation, identity and organizations, programs and enrollment, and reference business workflows. Product screens remain outside this phase.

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

| Command                      | Purpose                                                                                      |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| `npm run build`              | Build the API, verify the OpenAPI and SDK artifacts, then build the SDK and package consumer |
| `npm run typecheck`          | Strictly typecheck the API, SDK, and consumer                                                |
| `npm run lint`               | Lint TypeScript and JavaScript with type-aware rules                                         |
| `npm run format`             | Check formatting                                                                             |
| `npm test`                   | Run real workspace tests                                                                     |
| `npm run smoke`              | Start the built host and call it through the generated SDK                                   |
| `npm run db:verify`          | Recompile the logical model and check generated SQL drift                                    |
| `npm run db:apply`           | Apply and catalog-verify the schema on an explicitly disposable PostgreSQL 18 database       |
| `npm run db:scenarios`       | Replay all registered database scenarios on a disposable database                            |
| `npm run db:seed`            | Load the deterministic synthetic ecosystem into the configured disposable database           |
| `npm run db:migrate`         | Apply the append-only baseline migration after an explicit two-variable target confirmation  |
| `npm run contracts:generate` | Regenerate the code-first OpenAPI document                                                   |
| `npm run contracts:check`    | Fail on contract drift                                                                       |
| `npm run sdk:generate`       | Regenerate SDK types from OpenAPI                                                            |
| `npm run sdk:check`          | Fail on generated SDK drift                                                                  |

Database commands use libpq variables documented in [.env.example](.env.example). `db:migrate` additionally requires `MIGRATION_DATABASE_URL` and `BECOMUNA_ALLOW_DATABASE_MIGRATION=1`; the operator remains responsible for verifying the target is approved and isolated. The command uses the real baseline migration and never provides a destructive rollback.

## Package boundaries

- `apps/api`: HTTP host and composition root. Includes health, identity, organization, programs, instruction, learning, conferences, and commerce reference routes.
- `apps/web`: isolated build-time consumer proving the Brentwood package contract; it is not an application screen.
- `packages/database`: one canonical model, compiler, SQL, immutable forward migrations and verification evidence.
- `packages/contracts`: the canonical generated OpenAPI artifact.
- `packages/sdk`: TypeScript types generated from OpenAPI plus the typed HTTP client.

The domain and authorization implementation packages are intentionally absent until their concrete boundaries are needed.

## Reproducibility and readiness

See [SETUP-READINESS.md](docs/setup/SETUP-READINESS.md) for gate status and blockers. The
canonical database foundation is green in root CI, but this is not a production-readiness claim.
WS-00, WS-01, and WS-02 have development acceptance; see [WS-00](docs/api/workstreams/WS-00.md). Live WS-02 Neon HTTP replay, provider integration, complete production authorization acceptance, Brentwood owner signoff and whole-system design lock remain open.
