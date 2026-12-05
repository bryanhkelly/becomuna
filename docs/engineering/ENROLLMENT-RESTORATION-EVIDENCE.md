# Enrollment restoration checkpoint

Status: partial implementation; not accepted or production-ready.

## Authority and scope

- CAN OS reference: `e8a513cded5e3140551f92e2ef464444b49f3324`.
- Reference paths: `src/domain/site-enrollment-opportunities.ts`,
  `src/modules/enrollment/enrollment-form.server.ts`,
  `src/modules/enrollment/guardian-enrollment-changes.server.ts`, and
  `docs/releases/WS2-ENROLLMENT-LIFECYCLE-MERGE-READINESS.md`.
- Current Becomuna: `apps/api/src/modules/programs/routes.ts`,
  `apps/web/src/pages/enrollments.tsx`,
  `apps/web/src/pages/registration-page.tsx`, and
  `apps/api/tests/integration/programs-enrollment.test.ts`.
- Preserve native Classes and common program/class enrollment; no parallel
  school, camp, enrichment, adult, or noncredit enrollment model.

## Coverage and acceptance

| Scenario              | Existing implementation inspected                             | Required acceptance still open                                                                             |
| --------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Grades 6–12           | Applications, decisions, credit placements, registrar records | Guardian intake, forms/evidence review, offer acceptance, school entry and exit, downstream roster and SIS |
| Summer                | Deployment, Class, capacity, guardian registration            | Seasonal dates, minor consent, multiple children, waitlist promotion, roster, withdrawal                   |
| After-school          | Same deployment and placement commands                        | Recurring participation, guardian consent, site eligibility, attendance and pickup integration             |
| Adult and older adult | Discovery and registration, noncredit/audit, capacity         | Current consent, self-registration, cross-provider authority, paid/sponsored entitlement, completion       |
| All                   | Reservations, waitlist, transfer, repeat, cohorts             | Persisted readback, denied access, concurrency, replay, correction, notifications and reporting            |

The existing integration test source includes credit and noncredit placements,
guardian enrollment, and independent SQL assertions. Source inspection is not
execution evidence. The CAN OS reference itself documents unfinished gates.

## Implemented in this checkpoint

The operator enrollment workspace uses the existing scoped SDK query hook,
passes its cancellation signal to the SDK, remounts forms when the session
scope changes, uses the shared form's stable idempotency key, and traverses
the canonical opaque placement cursor instead of stopping at 100 rows.
No new database objects, routes, SDK operations or design-system components.

## Open dependencies and verification

- Programs/registration owner: publish an authorized current consent-policy
  read projection (exact version, text and digest) and wire the existing
  acceptance command; do not synthesize consent or expose private records.
- Admissions owner: reconcile school and youth intake with existing
  applications, requirements/evidence, admission offers and placements.
- Programs owner: reconcile invitation, approval, waitlist/reservation readback
  and lifecycle notifications, including recovery after reload.
- App and reporting owners: finish role-specific discovery, registration,
  registrar processing, roster and downstream scenario acceptance.
- Execute canonical integration tests and production-built browser journeys
  with disposable authenticated personas; exercise all rows above, including
  same-payload retry, changed-payload conflict, and context isolation.
- Required CI: verify and browser-regression on the exact integration revision.
  Local checkout failed because GitHub DNS was unavailable. No runtime,
  database, contract regeneration, Brentwood or end-to-end result is claimed.
- No migration allocated or applied; primary remains unchanged.
- Integration owner must review current main and all applicable gates before
  merging. This checkpoint does not satisfy the restoration definition of done.

## First CI result

Run [47531024268](https://github.com/bryanhkelly/becomuna/actions/runs/47531024268)
failed both gates. The enrollment page was unchanged by Prettier; this
register and the shared study-group browser script required formatting.
The browser build reached production sign-in checks, but the native
synthetic authentication bootstrap failed because the required migration
ledger row was missing. Authenticated enrollment acceptance did not run.
Do not bypass the bootstrap or the migration ledger check. Coordinate the
shared CI and migration remediation with the integration owner.

## Second checkpoint

- Registration now requires the signed-in actor's own context and provides
  the existing context-switch command for a guardian who is viewing a child.
- Guardian-authority discovery traverses canonical SDK collection pages and
  fails closed when the complete collection cannot be loaded. Distinct current
  enrollment-purpose dependents remain selectable.
- Added focused tests for actor attribution and multiple dependent selection.
  These tests are committed; authenticated execution is not yet confirmed.
- Existing draft [PR #72](https://github.com/bryanhkelly/becomuna/pull/72)
  already owns the restricted consent and registration readback. Reuse it;
  its proposed migration 0050 collides with main's student-care migration and
  main's manifest already reaches 0052. The integration owner must allocate
  a fresh migration, regenerate all canonical contracts, and reconcile the
  registration page changes in this PR. Coordination comment posted on #72.
- The first CI run is not acceptance. Latest revision must pass both canonical
  jobs. No database migration was assigned or applied by this checkpoint.
