# Becomuna

Becomuna is a community learning platform built on one canonical PostgreSQL model, Fastify HTTP API, generated OpenAPI contract and TypeScript SDK, and a Brentwood-based web application. It includes institutional administration, programs and enrollment, learning and instruction, communications, commerce, launch, and reporting capabilities at differing levels of acceptance.

## Repository status

Run the following from the repository root to inspect the current checkout:

```sh
npm run status:repo
```

The inventory derives migration counts, the last registered migration, a candidate next identifier, OpenAPI operation counts, and database scenario file counts from canonical sources. CI verifies migration sequence, file registration, artifact checksums, the latest model pin, and unique operation identifiers. The candidate identifier is not a migration reservation: coordinate with the integration owner and inspect active branches and pull requests.

Repository inventory is not acceptance evidence. Consult [GitHub Actions](https://github.com/bryanhkelly/becomuna/actions), the [phase evidence and historical checkpoints](docs/api/phases/README.md), [capability registry](docs/capabilities/registry.csv), and [setup readiness](docs/setup/SETUP-READINESS.md). Verify the actual target database ledger and deployed revision independently before claiming runtime acceptance.

## Architecture

- **Database first.** `packages/database/model/logical-model.json` is the authored model. `schema/compile_schema.py` produces the canonical `schema.sql`. Restricted commands, security SQL, and append-only migrations preserve integrity and authorization. Review authored model and migration bodies, not generated SQL alone.
- **One mutation boundary.** `apps/api` hosts Fastify modules. Protected requests use the verified actor and restricted database transaction boundary in `apps/api/src/foundation/database.ts`. There is no direct browser-to-database access.
- **One contract.** Generate OpenAPI from registered routes into `packages/contracts/openapi/openapi.json` and SDK types into `packages/sdk`. Never edit generated contracts or types manually.
- **One product application.** `apps/web` contains the authenticated product and public web experiences. Brentwood is the sole authenticated visual design authority; use its approved package without visual overrides.
- **Demand-driven activation.** Provider adapters and modules are not active merely because source exists. Register and verify only approved consumer-driven capabilities using the existing component registry.

## Engineering and integration

Follow [AGENTS.md](AGENTS.md), the [API development standards](docs/api/foundation/DEVELOPMENT-STANDARDS.md), and the [capability restoration standard](docs/engineering/CAPABILITY-RESTORATION-STANDARD.md).

Review current main, open and draft pull requests, relevant branches, and existing implementations before changing code. The designated integration owner serializes merges and migration allocation. Both canonical CI jobs, `verify` and `browser-regression`, must succeed on the same proposed integration revision before merge. Verify main again after integration; do not equate a green build with deployed or operational acceptance.

Historical phase directives describe their own original scope and evidence. Separately authorized reporting and application work may be present while earlier phase acceptance remains outstanding; their presence is not a declaration that any phase passed. Preserve accepted baseline tags and evidence.

## Prerequisites and setup

- Node and npm versions from [package.json](package.json) and [.nvmrc](.nvmrc).
- Python version from [.python-version](.python-version).
- PostgreSQL 18 client and disposable PostgreSQL 18 server for database and integration acceptance.
- FFmpeg, Chromium, and PDF inspection tools for the applicable full test suites.

```sh
npm ci --no-audit --no-fund
npm run check
```

The committed lockfile installs the retained, checksum-verified Brentwood artifact; no source copy or separate design system is required. Use [.env.example](.env.example) and [build, release, and deployment guidance](docs/setup/BUILD-RELEASE-DEPLOYMENT.md) for runtime configuration. Never commit credentials.

## Commands

| Command                                          | Purpose                                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `npm run build`                                  | Build the API, verify OpenAPI/SDK artifacts, then build the SDK and web application |
| `npm run typecheck`                              | Strictly typecheck the API, SDK, and web application|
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


Use `npm run status:repo` for the current inventory and `npm run test:browser` for authenticated production-build browser regression. Use `npm run security:audit` to inspect production dependency advisories.

## Canonical database and release

Runnable wrappers and their ledger manifest are in `packages/database/schema/migrations/`. Immutable SQL bodies are in `packages/database/schema/forward/`; historical bootstrap artifacts are retained alongside the wrappers. The logical model, generated schema, and manifest must agree. Never modify a recorded migration; introduce a new coordinated forward migration.

Run fresh and populated upgrade verification, database scenarios, restricted-role API tests, and migration replay on approved disposable PostgreSQL targets using `BECOMUNA_DISPOSABLE=1`. The canonical migration runner additionally requires `MIGRATION_DATABASE_URL` and `BECOMUNA_ALLOW_DATABASE_MIGRATION=1`. WS-00 owns primary migration application, which requires separate explicit owner authorization. Never reset primary or rotate shared credentials as routine work.

See [database provenance](packages/database/PROVENANCE.md), [API handoff](packages/database/docs/API-HANDOFF.md), and [historical primary migration evidence](docs/api/phases/PRIMARY-MIGRATION-SEQUENCE.md). Ledger evidence is dated; query the target before reporting its current state.

## Verification

`npm run check` covers source checks, repository inventory, generated artifacts, architecture, Brentwood, database schema drift, unit tests, and smoke. The repository's canonical workflow additionally executes real PostgreSQL catalog verification, database scenarios, migration equivalence, reporting acceptance, authenticated API workflows, PDF rendering, and browser regression. Exact-head CI, isolated database acceptance, primary migration, deployment, and external provider acceptance are distinct gates.
