# Academic transcript restoration — partial implementation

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
