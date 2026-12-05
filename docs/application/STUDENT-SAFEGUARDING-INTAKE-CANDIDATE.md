# First-observer safeguarding intake candidate

The original candidate adds restricted commands over the existing safeguarding
report, case and event tables. It has now been promoted to canonical forward
migration `0046-student-safeguarding-lifecycle`. The historical candidate and
scenario remain as evidence. Production API registration, generated contracts,
application wiring and operational response coverage are still outstanding.

- Personal and guardian intake are bound to active enrollment and current
  relevant guardian authority; staff intake is bound to an assigned Class or
  session participant and current instructional permission.
- The authenticated reporter uses self context. Receipt readback returns only
  the report ID and actual receipt time; no case ID, narrative or case access.
- Operation-wide safeguarding authority is required to browse untriaged intake
  or create/link a case. Triage serializes on the report row. Case ownership is
  assigned only to the authorized triage actor.
- Exact retry preserves the original record; altered payloads conflict.
- All narratives are restricted. No dispatch, external reporting, notification
  delivery, emergency clearance or allegation finding is inferred.
- Site routing/coverage, responder assignment, separate ordinary behavioral
  incidents, progress and closure still need distinct implementation and
  acceptance. Before enabling API, explicitly bind requested site and
  operation to the resolved principal; deny cross-site and cross-operation
  requests. Do not grant ordinary reporters write_safeguarding.

## Acceptance gate

Verify active/self/guardian/teacher/facilitator receipts, invalid session,
unrelated learner, expired membership, revoked guardian authority and
cross-operation/site denial. Verify reporter cannot read raw reports or case,
and that operation-wide responder can triage once with exact replay, changed
payload conflict, and persisted case/event linkage. Verify concurrent intake
and triage and independent readback. No production migration or deployment
until those tests pass.

## Executed isolated evidence (December 5, 2026)

PostgreSQL 18, Neon branch `br-odd-paper-bezg6tnb`, ledger through 0020.
The candidate DDL and synthetic scenario ran in nested rollback-only
subtransactions. Successful assertions: learner, guardian and Class teacher
submission; exact replay; changed-payload rejection; own receipt; unrelated
receipt absence; unrelated subject rejection; learner triage denial; revoked
guardian denial; no reporter case grant; operation-wide responder queue;
triage linkage and exact triage replay. An independent read confirmed the
candidate function was absent afterward and zero synthetic Care fixture
persons remained. New branch creation was refused by Neon (branch limit).
No durable schema or production changes were made. This is not current-head
migration, concurrency, facilitator, cross-site, HTTP or browser acceptance.

## Extended isolated acceptance (December 5, 2026)

Re-executed the complete rollback-only scenario against PostgreSQL 18 on
`br-odd-paper-bezg6tnb` (0020 ledger). Added successful checks for:

- Site-scoped room facilitator with a real session assignment and participant;
  site derived from actual physical room reservations and supervision blocks.
- Caller-selected wrong site and another site's role both rejected.
- Linked intake accessible only to named, currently authorized case staff.
- Triage after withdrawal preserves the accepted report and investigation.
- Case state transitions through review, resolution and closure; duplicate
  event replay, changed-payload conflict, stale revision and invalid skip.
- Revoked case owner cannot read linked intake, replay triage or advance state.
  The legacy restricted-record projection now also requires a live case grant.

The candidate SQL and fixture were again rolled back. Primary schema untouched.
The scenario does not claim concurrency or current-head migration acceptance.

## Prepared canonical API

`apps/api/src/modules/sis/safeguarding-intake-service.ts` and
`safeguarding-intake-routes.ts` implement six canonical Fastify route definitions
over the candidate commands: submit, own receipt, intake queue, triage,
case-linked intake, and case transition. Operation and explicit site selection
are checked before SQL invocation; mutations require actor self context,
deterministic IDs, and verified receipts. Sensitive responses are private/no-store.
Scope unit tests are in `apps/api/tests/safeguarding-intake-scope.test.ts`.

These route definitions are **not registered** and are not generated into the
SDK yet. The migration is now allocated; complete current-head acceptance, register the
routes, regenerate and verify OpenAPI and SDK, and run authenticated HTTP/browser
workflows. Do not enable intake for
real students until designated responder coverage and non-app reporting paths
are operationally approved and verified. A receipt remains a stored observation,
not evidence of staff acknowledgment, dispatch, or outside reporting.

## Canonical migration promotion (December 5, 2026)

Commit `60e108a50e20348705e5a779ba5a095f357d2d40` added migration
`0046-student-safeguarding-lifecycle`, the frozen manifest entry, the compiled
schema and the canonical database scenario runner entry. Artifact SHA-256:
`002ff0ba4eca1291d84509d66612d9d10839843db93abaa9dce5ccf4974ca0e8`.

The full forward SQL chain 0037 through 0046 and the safeguarding scenario
executed successfully in a rollback-only transaction on Neon PostgreSQL 18
branch `br-winter-cake-bey8i1gx`, starting at ledger 0036. Independent readback
confirmed the original ledger, absence of the new function and zero Care
fixture rows. This is forward SQL acceptance, not migration-ledger execution
or fresh/current-head CI acceptance. Primary remains unchanged.

The prepared service now permits personal reporting by enrolled learners or
verified guardians without a staff workspace, relying on restricted SQL to
verify the enrollment and guardian relationship. Site/operation and self-context
checks remain required for institutional actions. Scope tests cover this
distinction. CARE-01 in the existing reference-workflows integration suite
registers the actual canonical route definitions only on its disposable test
app, and asserts receipt, replay, unauthorized access, triage, case-linked
intake, closure and independent database evidence. The test is authored and
committed; authenticated execution has not yet been confirmed.

CI for the promotion reached lint success but stopped at repository-wide
formatting. Production route registration and generated artifacts remain gated;
local repository checkout cannot resolve github.com from this environment.
