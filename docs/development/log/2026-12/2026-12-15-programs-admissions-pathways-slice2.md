# Programs admissions pathways slice 2 (admission lifecycle)

Date: 2026-12-15

Revision: `244ae150` on branch `cursor/pap-admission-lifecycle-0209`

## Changes

- Candidate and forward `0078-admission-application-lifecycle` SQL: draft save, submit-from-draft, withdraw, registrar under-review, offer accept/decline, and single-application detail readback.
- Integrated lifecycle commands and detail readback into `schema.sql`; submit command now promotes drafts instead of ignoring them.
- Programs HTTP: `getAdmissionApplication`, `saveApplicationDraft`, `withdrawApplication`, `markApplicationUnderReview`, `respondAdmissionOffer`; OpenAPI and SDK regenerated.
- Applicant panel: draft save, withdraw, and pending-offer accept/decline using new SDK operations.

## Evidence

- `npm run contracts:generate` and `npm run sdk:generate` completed locally.

## Verification (deferred)

- Disposable-database scenarios, integration tests, and canonical CI left to verification agent.
- Migration manifest ledger still ends at 0075; forward `0078` allocates after `0077-admission-offer-integrity` and `#166` `0076`.

## Remaining

- Promote `0077` / `0078` through WS-00 when predecessor migrations integrate on main.
- Program requirements framework, plan/progress read models, Brentwood reference surfaces (PAP intake).
