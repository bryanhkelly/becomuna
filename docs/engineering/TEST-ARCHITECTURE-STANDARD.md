# Test Architecture Standard

## Purpose and authority

This standard decides where each test belongs and how it creates the state it needs. It applies with [SCENARIO-DRIVEN-INTEGRATION-STANDARD.md](SCENARIO-DRIVEN-INTEGRATION-STANDARD.md), [CAPABILITY-RESTORATION-STANDARD.md](CAPABILITY-RESTORATION-STANDARD.md) and the [API development standards](../api/foundation/DEVELOPMENT-STANDARDS.md). The canonical HTTP API, OpenAPI contract and generated SDK are the preferred path for business workflows and synthetic business data. PostgreSQL remains the authority for integrity, authorization and lifecycle rules, and is tested directly where that is what is being verified.

The classification of every database scenario and API integration suite is recorded in [test-inventory.json](test-inventory.json) and enforced in CI by `scripts/check-test-architecture.mjs`.

## 1. Test layers

| Layer              | Verifies                                                                                               | Executes through                                                            | Lives in                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Database integrity | Constraints, triggers, row-level security, immutability, ledger arithmetic and concurrency on tables   | Raw SQL against the compiled schema, including writes that must be rejected | `packages/database/schema/scenarios/*.sql`, `concurrency_scenarios.py`         |
| Database function  | One `becomuna_auth` command or projection: authorization, preconditions, replay, conflict and results  | The restricted application role calling the function                        | `packages/database/schema/scenarios/*.sql`, `candidates/*-scenario.sql`        |
| API integration    | One module's HTTP contract: validation, error mapping, authorization over HTTP and readback            | The generated SDK against a disposable database                             | `apps/api/tests/integration/*.test.ts`                                         |
| Business workflow  | A multi-step, multi-persona lifecycle from legitimate starting state to persisted and reported outcome | The generated SDK only, with independent database readback                  | `apps/api/tests/integration/*.test.ts` and production-built browser regression |

Unit tests of pure modules stay in `apps/api/tests/*.test.ts` and are outside this classification.

## 2. Where state comes from

1. **Infrastructure bootstrap** may be raw SQL: migrations, runtime roles, the platform role catalog, identity bindings for synthetic OIDC subjects, and the root organization the first administrator acts in. It lives only in `packages/database/schema/fixtures/api_foundation_seed.sql` (API suites) and the scenario base world (`core.sql` and its successors for database suites).
2. **Business state for API and workflow tests** (organizations' operations, roles, curriculum, classes, enrollments, sessions, invoices, bookings and their results) is created through the SDK by the actors who would create it, using the shared builders in `apps/api/tests/integration/support/`. A test never writes a business table to reach a state a user could reach through the API.
3. **Prerequisites for database tests** may be raw rows when the test verifies database behavior that needs them. They are the minimum the assertion needs, are labelled as prerequisites, and are not presented as workflow evidence.
4. **A state the API cannot yet reach** is a missing operation, not a fixture. Record it in the inventory against the owning module and implement it there through the canonical route, service, database function, contract and SDK. Until then the test may use a labelled checkpoint (scenario standard, Gate E), and the workflow is not accepted.

## 3. Rules

- No test-only routes, services or database functions, and no `NODE_ENV` branches in product code that change behavior for tests. A command that fabricates prerequisites it should require (for example a synthetic qualification inside a production function) is a defect to fix in its module.
- No parallel ORM, query builder or persistence layer for tests or product code. Tests use the SDK; product code uses the module repository over the shared `Sql` interface.
- One disposable harness. Suites use `support/disposable-api.ts` for database reset, migration, runtime role, seed, identity provider and application startup. Suites do not copy it. It applies the migrations once, to a template named for their exact content, and gives each suite its own copy.
- No new seed files or fixture SQL. The harness applies only `api_foundation_seed.sql`; anything else a test needs is created through the API, or is a recorded missing operation.
- No new environment variables for tests. Suites use the existing `BECOMUNA_DISPOSABLE`, `BECOMUNA_ADMIN_URL` and `BECOMUNA_RUNTIME_URL` through the harness and do not read their own.
- No parallel harnesses, runners or test-only copies of product modules. Extend `support/disposable-api.ts` or `support/builders.ts` instead.
- Shared builders. `support/builders.ts` establishes common business state through the SDK: `grantAndAcceptRoles` (an administrator grants, the member accepts), `publishCurriculum` (author, approve, publish and optionally adopt for a class) and `scheduleSession` (schedule an occurrence and sync its activity plan). Add a builder when a second suite needs the same state; each builder asserts every step so a failure names the step.
- Raw SQL in an API suite is limited to independent readback (`SELECT`) and the infrastructure bootstrap above. Each remaining business write is debt recorded in the inventory with the operation that will replace it.
- Do not duplicate coverage. Remove a database scenario's lifecycle narration once an API or workflow test covers the same transitions with equal or stronger assertions. Keep its integrity, authorization, concurrency and lifecycle negatives in the layer that can prove them.
- Preserve negative coverage when moving a test. Every rejected path in the source must be asserted in the destination or remain in the source with a reason.
- Workflow tests start from legitimate prerequisites, never from preseeded results.

## 4. Enforcement

`npm run architecture:check` runs `scripts/check-test-architecture.mjs`, which fails when:

- a scenario run by `run_scenarios.py`, or any file in `scenarios/`, is missing from the inventory or has no layer;
- a scenario is newly classified as a business workflow;
- an API integration suite performs more raw business writes than its recorded baseline, or a new suite performs any;
- any suite defines its own database reset or identity provider;
- `api_foundation_seed.sql` grows beyond its recorded statement count;
- product or test code imports an ORM or query builder (`drizzle-orm`, `prisma`, `@prisma/client`, `typeorm`, `sequelize`, `knex`, `kysely`, `mikro-orm`). The [Drizzle assessment](DRIZZLE-ASSESSMENT.md) records why.

Baselines only decrease. Lowering one is part of the change that removes the debt; raising one is not allowed.

### Operation evidence

The integration run records every canonical operation the API answered, from the responses themselves (`scripts/record-operations.mjs`). `scripts/operation-evidence.mjs` then requires one accepted request and one refused request (401, 403 or 404) for each operation. A command that needs no sign-in has nobody to refuse, so a 422 is its refused request. `scripts/operation-evidence-gaps.json` lists the operations still short of that. It only shrinks: a new operation arrives with its tests, and an operation named as now covered is removed from the list. An accepted request shows the operation works for an authorized caller; the suite still has to assert the stored result.

### Accessibility

The browser regression runs axe against WCAG 2.2 A and AA on every page it inspects, at every width, theme and role. Critical, serious and unrated problems fail the run, which names all of them at its end. Moderate and minor ones are recorded in `coverage.json`. Fix the page or, for a component, Brentwood; do not exclude a rule or an element.

## 5. Moving a scenario

1. Classify it and list what depends on its rows (the inventory records dependents).
2. Map each step and assertion to an existing API test, a new API test, or a database assertion that must stay.
3. Implement missing operations in the owning module.
4. Write or extend the API or workflow test with the shared builders; keep the negatives.
5. Remove the SQL narration, keeping labelled prerequisites that later database tests still need.
6. Run `db:scenarios`, the affected integration suites and the full `verify` and `browser-regression` gates; update the inventory baselines in the same change.
