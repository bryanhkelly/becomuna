# Curriculum marketplace integration handoff

Source baseline: `6304d31c69df2bdc8c5ac4ee6970fe632e316046`. Issue #134 / AR-13. WS-00 owns allocation; the last registered migration at this baseline is 0069-site-operational-lifecycle. Do not assign the next number without coordination.

## Candidate assembly order

1. curriculum-license-replay-candidate.sql
2. curriculum-purchase-preconditions-candidate.sql
3. curriculum-license-fulfillment-candidate.sql
4. curriculum-marketplace-order-candidate.sql
5. curriculum-commerce-candidate.sql
6. curriculum-licensed-adoption-candidate.sql
7. curriculum-refund-candidate.sql
8. curriculum-supplier-earnings-candidate.sql
9. curriculum-distribution-rights-candidate.sql
10. curriculum-marketplace-read-candidate.sql
11. curriculum-offering-publication-candidate.sql
12. curriculum-offering-pricing-candidate.sql
13. curriculum-commercial-terms-candidate.sql
14. curriculum-payable-review-candidate.sql
15. curriculum-local-delivery-candidate.sql

Reconcile the eleven nullable columns and five named checks in curriculum-marketplace-model-delta.json with the latest authoritative logical model. Keep all preexisting migration artifacts immutable. Translate the candidate ALTER TABLE operations into the coordinated forward migration and compile the baseline schema from the logical model rather than duplicating structural DDL. Candidate files contain owner-only ACLs, not final application permissions. The replay HTTP regression patch must be reconciled with existing test source and activated with the corresponding schema change.

## Disposable canonical migration rehearsal

Run `python packages/database/schema/closure/stage_curriculum_marketplace.py /tmp/becomuna-curriculum-rehearsal` with a new destination. The staging utility copies the canonical model, immutable migration chain and existing runner; appends only the eleven reconciled fields and five checks; builds a guarded fresh/upgrade forward artifact; emits the predecessor-bound migration wrapper and checksums; and runs the canonical compiler. It does not modify the working repository or allocate a migration number. Its suffix is rehearsal-only.

Use `--verify` with `BECOMUNA_DISPOSABLE=1` to run the existing `scripts/verify-migration-equivalence.mjs` from the staged copy against approved disposable PostgreSQL, followed by eleven-column, twelve-constraint (five checks, seven foreign keys), three-trigger and rehearsal-ledger comparisons. The existing `db:scenarios` runner invokes this mode; the equivalence targets are disposable and recreated by the existing runner. Candidate operations remain private pending coordinated registration and restricted-role acceptance. Do not promote generated artifacts or apply to primary without allocation, review and acceptance.

## API integration contract

Extend the owning commerce module, use existing withPrincipal/requireCommandAttribution and workspace-selection policies, generate OpenAPI/SDK from actual registered routes. No second commerce registry. Read contract candidates:
- list_curriculum_marketplace: buyer organization, title or supplier search, UUID cursor, page limit; released and eligible offers only, price decimal string, supplier/distributor, pinned version and license term. No raw terms or private locators.
- list_acquired_curriculum: licensee organization, cursor and limit; history includes refunded/revoked licenses; license_effective is commercial validity, not asset delivery authorization.
- list_managed_curriculum_listings: supplier or distributor organization, cursor and limit; management status, not buyer-specific eligibility. No other tenant's listings.
- New grant/revoke, propose/accept, delist, order, fulfill and accrual commands use authenticated session, stable request-derived identifiers where applicable and exact organization scope. Existing invoice/payment/refund and Files operations remain canonical; inspect their HTTP service authority and compatibility before exposing organization purchases.

## Native operational prerequisites

Offering publication now has an additive database signature accepting ordered published curriculum version IDs; one canonical implementation owns publication and ordered curriculum pins, and the legacy signature delegates with an empty pin list. Omitting or retrofitting pins on a replay is rejected. The restricted SQL regression uses actual author, review, publish and offering publication commands, not inserted course or offering records. The existing Programs service and repository support optional ordered curriculum selection; expose the field in the existing `publishOffering` route and generated SDK only with the coordinated migration and precise grant. The new signature does not expose a post-publication association writer. Price publication, scheduled activation, one-way expiry and paginated owner inventory now have native Commerce database commands; organization-wide finance permission and exact publisher ownership are required. Multiple explicitly selected price records are allowed; amounts/currencies/starts cannot be changed by these commands. Existing checkout pins the accepted price and evaluates its current interval. Retirement is one-way; future prices cannot be cancelled before their start under the existing interval constraint. Bilateral compensation uses existing Organization affiliation commands and Commerce revenue-share revisions with typed proposal/decision lineage. Both parties require organization-wide finance and manager authority for commercial decisions; acceptance or rejection belongs to the distributor, pending withdrawal belongs to the supplier. The exact accepted revision is pinned into each distribution mandate. Multiple revisions may remain effective and explicitly selected; no silent replacement or retroactive change. Future expiry and relationship termination constrain new mandates; no payout activation or automatic settlement is implied. The rejected HTTP fixture commit 53a603d is not an acceptance artifact and must not be integrated. Product acceptance must use actual composed application and normal command paths.

## Acceptance gate

The preallocation candidate assembly was historical rehearsal evidence. The numbered migration `0071-curriculum-marketplace` is registered in PR #139 with frozen model and forward hashes; the existing Commerce module registers 19 operations and the Programs publication schema accepts ordered curriculum pins. The canonical compiler, generated OpenAPI/SDK and migration-equivalence runner remain authoritative. No candidate overlay or temporary grants may substitute for installed migration verification.

The existing `db:scenarios` runner exercises the registered lifecycle in compiled and migrated databases and runs the exact structural and permission checks on fresh, upgrade and compiled disposable catalogs. Preserve the separate owner-only `curriculum-purchase-preconditions-scenario.sql` (legacy unpinned fixtures, private predicate behavior) alongside the restricted `curriculum-license-fulfillment-scenario.sql` (actual scoped commercial commands and installed grants). Both roll back. Explicitly check private mandate/payment predicates are not executable by the app or PUBLIC. Do not infer rights from legacy structural validity or issue a license without the full pinned command checks.

The authenticated SDK integration in `launch-workflows.test.ts` covers native publication, free pricing, listing, acceptance, purchase replay, unauthorized fulfillment and license readback. This is not live provider settlement or a complete production UI journey. Actual HTTP signed-download byte verification and paid operational delivery, corrections, reporting and settlement acceptance require remaining scenario reconciliation; live payment and payout activation is outside the approved scope.

Both canonical CI jobs passed on prior head `5935ff322716d7892cd2103dfe16e03516177c87` (run 49280739900). Main documentation reconciliation and restoration of the standalone private-predicate regression require new exact-head CI and independent review. Primary is verified through 0070 at this checkpoint; no primary 0071 application is claimed.

## Delivery and compensation separation

The explicitly designated curriculum license offering cannot also be deployed as a tuition-bearing offering. The existing deployOffering command locks the offering version and rejects commercial mandates; commercial product eligibility excludes already deployed versions. Institutions publish local delivery offerings with their own pricing and use the acquired version through the existing class adoption contract. The combined regression uses independent local offering publication, explicit local free pricing, registration and actual enrollment commands. Deployment/class setup remains lower-level scaffolding pending composed, multi-transaction operating-authorization acceptance. No new delivery entity.

## Learning evidence and commercial access

The existing authenticated Learning event command requires a currently accessible adoption for new activity evidence, reusing the same private adoption predicate as instructional reads. An exact accepted event replay is still a historical receipt; completion derived from accepted evidence is preserved. Client event timestamps cannot authorize new activity after refund or license revocation. The combined restricted regression exercises actual study start, event, completion, readback, full refund, replay and denied new event. The existing activity projection allows the canonical API's 101-row lookahead. No new Learning API or independent authorization model.
