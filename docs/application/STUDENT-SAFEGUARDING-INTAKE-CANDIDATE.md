# First-observer safeguarding intake candidate

This candidate adds restricted commands over the existing safeguarding report,
case and event tables. It is deliberately not in the frozen migration ledger.
It is not enabled in the API until isolated acceptance, migration allocation,
generated contracts and application wiring are complete.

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
