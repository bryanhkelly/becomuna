# Drizzle assessment

Assessed December 28, 2026, as part of the test architecture reassessment. The question was whether Drizzle ORM or Drizzle Kit should be adopted for product code, tests or migrations.

## Recommendation

Do not adopt Drizzle. Keep the ban in [the test architecture standard](TEST-ARCHITECTURE-STANDARD.md) and its CI check (`scripts/check-test-architecture.mjs`).

## How data access works today

- The API connects as `becomuna_api_runtime`, a member of `becomuna_app`. Every business read and write calls a `becomuna_auth` function. The API calls about 990 distinct functions and runs no table SQL of its own.
- The functions are `SECURITY DEFINER`. They resolve the actor from the authenticated session, check permission, scope and workspace, and write audit events. Row-level security covers the tables that the application role can read directly.
- `packages/database/model/logical-model.json` is the single description of tables. The compiler turns it, plus the ordered forward artifacts, into `packages/database/schema/schema.sql`. The migration manifest and its checksum ledger are the only way schema changes reach a database.

## Why Drizzle does not fit

- **It works around the authorization boundary.** Drizzle's value is typed queries against tables. Here, tables are not the API's interface: the functions are. Typed table queries would invite reads and writes that skip the actor, permission and audit checks the functions enforce.
- **It adds a second schema model.** Drizzle needs the tables declared in TypeScript. That would duplicate the logical model, and the two could drift. The integration rules forbid alternative database models.
- **It adds a second migration system.** Drizzle Kit generates and applies its own migrations. That would compete with the manifest, the predecessor guards and the primary migration process that the owner authorizes.
- **Tests would gain nothing they need.** The standard asks tests to build state through the API and the generated SDK. Raw SQL is kept for bootstrap and database-level verification, which needs plain SQL rather than an ORM.

## What would help instead

The real gap Drizzle might seem to fill is typing of function results: repositories declare row types by hand next to each `sql.query`. If that becomes a problem, generate those types from the compiled schema's function signatures. That keeps one source of truth and no new runtime dependency. It is not scheduled.
