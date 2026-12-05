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


## Third checkpoint — applicant-facing admissions

- Added `apps/web/src/components/admission-application-panel.tsx` and wired
  it into authorized discovery for active credit-eligible deployments, including
  deployments without Classes. This is an intentionally narrow first consumer:
  noncredit application policies and configurable intake are not yet exposed.
- Shared guardian-authority pagination and applicant selection through
  `apps/web/src/lib/use-enrollment-applicants.ts` in admissions and registration.
  Commands remain attributed to the actor's own context. The current browser
  visit retains command keys and receipts per applicant; persistent status
  recovery across visits still requires the database/API read projection.
- Added `packages/database/schema/candidates/admission-application-readback.sql`:
  exact deployment and applicant, keyset pagination, current self/enrollment
  guardian access, latest decision, associated offer and expiry; no internal
  decision reasons. PUBLIC execute revoked; becomuna_app execute granted.
- Installed the candidate on isolated Neon branch
  `br-shiny-resonance-bea4i6x9` (parent `br-odd-paper-bezg6tnb`), database
  `becomuna_test_core`, PostgreSQL 18.7. No primary database change.
- Executed the 20 statements of
  `packages/database/schema/candidates/admission-application-readback-scenario.sql`
  inside a connector transaction with savepoint rollback. An initial run found
  the existing open-application uniqueness constraint on the unrelated
  synthetic fixture; corrected that fixture to terminal state and reran.
  All assertions passed: self, enrollment guardian, care-only denial, unrelated
  person and deployment isolation, anonymous/revoked denial, cursor, latest
  denial superseding an earlier offer, expired offer readback, independent
  counts (3 applications, 3 decisions, 2 offers), restricted execute.
  Independent readback after rollback found zero ad520000 scenario application
  rows. Earlier ad510000 synthetic exploratory fixtures remain on this isolated
  branch only. These were database-role/actor-context checks, not authenticated
  API acceptance.
- The candidate is not a numbered migration. The migration owner must allocate
  and integrate it through the canonical migration runner; implement the typed
  Programs API read projection, regenerate the SDK, and replace visit-local
  receipts with persisted status and registrar queue/decision workflows.
- Previous CI run
  [47531736097](https://github.com/bryanhkelly/becomuna/actions/runs/47531736097)
  failed on shared browser-regression script formatting and native authentication
  migration bootstrap. The prior enrollment files were unchanged by formatting.
  Do not weaken gates or fabricate migration history. The latest revision still
  needs both jobs green, full authenticated business regression and integration
  review. Primary unchanged; PR #82 remains unmerged.
