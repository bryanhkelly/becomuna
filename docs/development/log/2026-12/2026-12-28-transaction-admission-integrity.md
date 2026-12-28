# Transaction and admissions integrity

- **Authorization:** product-owner directed follow-up across the ecosystem; explicitly authorized applying new migrations to primary once eligible.
- **Migration:** 0238 (reserved on main by a3a6dad), follows 0237, release first.

## Meaningful changes

Recovered the earlier scoped commerce and data-access work against current main, preserving concurrent changes. Material purchase retries use durable request identities and the existing buyer/beneficiary/price checks; a failed signer rolls back download issuance. The purchase UI keeps the explicit buyer and accepted receipt. Finance, material, tutoring, launch approvals and learner requests use bounded keyset projections and report incomplete legacy reads. SDK iteration stops on repeated cursors. The app loads sales data by active view and uses scoped invalidation. The admission trigger enforces configured grade selections at submission and offer creation/reactivation, sharing the configuration lock. Lesson authoring checks the editor's revision under the existing course lock. Presentation cache keys are isolated by pairing instance. Bulk family invitations request account email submission and report accepted/unconfirmed/unavailable separately from delivery, retaining private copy fallback.

## Verification

- API compiled; generated OpenAPI and SDK from the registered routes; SDK built; web typecheck completed.
- Migration manifest/predecessor checks passed. Guarded exact 0238 artifact was rehearsed on independent Neon branch br-curly-field-be6vzyxp at 0237. Readback confirmed 0238, three admission guards, no direct application read of retry aliases, only the checked lesson write exposed to the application role.
- Full regression and integration suites not rerun locally, as directed. The isolated readback proves DDL and ACL installation, not all business transactions.

## Remaining work

- Release the API that carries 0238 before primary application; record the exact release, primary ledger and checksums after application. Existing notification delivery, program-defined checklist and explicit roomless site attribution need their own coordinated slice. Provider acceptance is not an email delivery receipt.
- Reconcile exact current Brentwood and Website Templates release artifacts through their established acceptance gates.

## References

- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [0238 SQL](../../../../packages/database/schema/forward/0238-transaction-admission-integrity.sql)
