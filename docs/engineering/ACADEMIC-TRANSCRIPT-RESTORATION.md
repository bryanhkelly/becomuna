# Academic transcript restoration — partial implementation

**Earlier restoration checkpoint.** Later integration source registers migration `0059-academic-transcript-snapshot`, adding version-2 identity and credit provenance for newly issued records without rewriting older snapshots. See the [consolidation checkpoint](CONSOLIDATION-CHECKPOINT.md). Reassess original open items below against current source and actual acceptance; do not recreate completed snapshot work.

Reference: CAN OS `e8a513cded5e3140551f92e2ef464444b49f3324`
(`src/routes/admissions.transcripts.tsx`, `src/routes/student.report-card.tsx`,
`src/routes/guardian.report-cards.tsx`, `src/routes/admissions.credential-delivery.tsx`,
`src/routes/admissions.my-credentials.tsx`, `src/routes/operations.transfer-records.tsx`).

Becomuna base inspected: `c23aeaa32cd1bfdb5a818ee61b418379fe19fc1e`. Scope is institutional academic
transcripts, not timed media captions or noncredit certificates.

## Existing canonical capability

- WS-05: restricted issuance/reissue from adopted official grades and credit
  awards, grade pins, immutable snapshots, issuer operation authorization.
- GET/POST `/api/v1/academic-transcripts` and generated SDK.
- Registrar issuance form, learner and represented-dependent record routes.
- Existing academic issuance database scenarios and API-E2E-07. Historical
  evidence is not acceptance of this change.

## Changes in this revision

Shared Brentwood transcript coursework table and issuance view replace JSON
dumps in the registrar and learner/family surfaces. Display is limited to
facts present in the existing snapshot; it does not calculate grades or
credits, declare a revision current from a partial collection, or certify
graduation. Unit tests cover flexible grade results and returned revision
lineage. No database, migration, API, SDK, or Brentwood package change.

## Required work still open

- Institutional transcript candidate discovery by authorized student name;
  eligibility and issuer selection, purpose, and correction UX.
- Immutable student/issuer/course/term identity and grade/credit provenance;
  distinguish unrecorded from awarded zero credits. Preserve old snapshots,
  do not retrospectively substitute current course or institutional names.
- Explicit handling of approved withdrawals and issuer-scoped transfer credit.
- Canonical authorized PDF generation, delivery/release purpose and expiry,
  revocation, audit and transfer handoff. Reconcile with report-card,
  credential and communications owners before allocating migrations.
- Role, replay, denial, correction, isolation and persisted-readback scenarios;
  browser regressions and Brentwood gates on the exact proposed revision.

## Acceptance status

Not accepted. Direct checkout failed because GitHub DNS is unavailable from
the execution environment. No local build, isolated migration, full regression
or browser verification has been executed. Primary and deployment unchanged.
Merge only after the designated integration owner verifies the applicable
gates. Do not mark the capability complete from this partial restoration.

## Second implementation increment

Registrar issuance now selects an academic student by returned student number
rather than requiring a manually entered UUID, uses bounded SDK pagination,
and only offers issued, non-superseded corrections for the selected student.
Incomplete collections disable issuance rather than implying eligibility from
a partial list. The restricted issuance command remains authoritative. The
existing API-E2E-07 scenario now includes exact replay, stale correction
denial, and independent comparison of the original persisted snapshot after
correction. These tests are added, not yet executed.

CI run 47530864361 failed on the first increment: the verify job reported
formatting in the pre-existing scripts/web-browser-regression.mjs; browser
regression stopped during synthetic native bootstrap because the ledger lacked
0038-native-access. Authentication/migration and browser regression owners must
reconcile the missing canonical migration and formatting; no bypass or test
weakening is included. Direct checkout remains unavailable (GitHub DNS).

## Third implementation increment: immutable snapshot v2

The report-card and credential restoration branch already owns noncredit
credential storage and institutional report-card read projections. Do not
duplicate those mechanisms. Academic transcript issuance remains in the
existing SIS command and academic_record_issuances table.

Added unallocated SQL candidate
`packages/database/schema/candidates/academic-transcript-snapshot-v2.sql`.
New issuances pin names, course and checkpoint titles, academic terms, issuer,
and scoped credit award identities with exact decimal strings. Prior snapshots
are unchanged. Old snapshots keep their original required fields; new metadata
is optional at the HTTP boundary. Coursework credit is not a graduation
calculation or total of recognition-only awards.

Canonical API response schema, alignment test and Brentwood consumer updated.
The integration owner must allocate a migration against the current manifest
(main observed through 0052), apply to a disposable database, regenerate
OpenAPI/SDK using the existing generator and run the complete gate. No
migration number allocated here because parallel credential, attendance,
messaging and reporting candidates are being integrated by the designated
owner. Prior CI 47531707359 remained blocked at formatting and native
bootstrap; no acceptance claimed.
