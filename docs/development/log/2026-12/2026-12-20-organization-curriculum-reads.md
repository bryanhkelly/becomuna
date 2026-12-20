# Organization curriculum reads (0157)

Date: 2026-12-20. Product owner directed: curriculum should show "the card interface of the programs/curriculum available" and "each card should go to the curriculum detail screen". The owner approved adding a database read for this and verifying it on a temporary Neon branch.

Status: **implemented on branch `work/all-screens-nav` (base `49e09fa4`), uncommitted. Migration `0157-organization-curriculum` is registered locally and is NOT allocated on main and NOT applied to primary `becomuna_v1`.** The branch `claude/dazzling-keller-eebth6` also proposes a `0157` (`0157-site-compliance-documents`). Whichever lands on main second must be renumbered.

## Meaningful changes

- **Migration `0157-organization-curriculum`** (only adds functions, no table changes):
  - `list_organization_curriculum` lists the courses an organization publishes. Each course comes with its latest version, its latest published version, its version count and the unit count of its latest version. The most recently changed course comes first, ordered by the creation time of the latest version and then the course id. The page key is a course id of the organization; any other key is refused. An optional search matches the title or code, ignoring case.
  - `get_organization_curriculum` reads one such course. It returns the versions, newest revision first, each with its latest review decision. It also returns the units of the latest version in order, with lesson and activity counts. Finally it returns the current adoptions by classes in the organization's own operations; cancelled classes and other organizations' classes are left out. A course of another organization reads as nothing.
  - Both functions use the curriculum library authority of `0071` (`require_curriculum_library_actor`). They are executable by `becomuna_app` only.
- **API** (OpenAPI and SDK regenerated), in the Programs module:
  - `GET /api/v1/organizations/{organizationId}/curriculum` (`listOrganizationCurriculum`).
  - `GET /api/v1/organizations/{organizationId}/curriculum/{courseId}` (`getOrganizationCurriculum`).
  - Both are organization-wide reads with `Cache-Control: no-store`. A course or organization outside the caller's authority returns 404.

## Verification

- **Schema and contracts:** `db:verify`, `migrations:check` (157 migrations), `contracts:check`, `sdk:check`, the SDK build, `foundation:check` and `architecture:check` passed.
- **Code:** API typecheck and ESLint passed. API `npm test` gave 359 of 362 passing. The three failures are FFmpeg and the website-renderer reference bundle, which this change does not touch.
- **Temporary Neon branch** (`becomuna-v2-db`, branched from primary, deleted afterwards):
  - The `0156` ledger row matched the wrapper guard. The forward artifact was applied by SQL and recorded with the manifest checksums (157 ledger rows). The migration runner was not used: `psql` is not installed on this machine.
  - The new functions are security definer, executable by `becomuna_app` and not by PUBLIC. An invalid session is refused with `42501`.
  - On synthetic rows, with the library authority check stubbed: the order, the keyset pages, title and code search, latest and published versions, unit, lesson and activity counts, and hiding another organization's course all behaved as specified. A foreign page key was refused with `22023`.
- **Not run:** the runner rehearsal, a fresh migration from zero, `db:scenarios`, and the new integration test `organization-curriculum`. All of them need `psql` and a local PostgreSQL.

## Remaining work

- Install the PostgreSQL client and server locally. Then run the runner rehearsal, the fresh migration, `db:scenarios` and the integration test.
- Allocate `0157` (or the next free id) on main before merging.
- Get separate owner authorization before applying to primary.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Migration](../../../../packages/database/schema/forward/0157-organization-curriculum.sql)
- [Integration test](../../../../apps/api/tests/integration/organization-curriculum.test.ts)
- [Marketplace library reads](../../../../packages/database/schema/forward/0071-curriculum-marketplace.sql)
