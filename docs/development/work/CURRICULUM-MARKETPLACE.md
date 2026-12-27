# WS-CURRICULUM-MARKETPLACE: Canonical institutional curriculum distribution

Owner-approved bounded work in [issue #134](https://github.com/bryanhkelly/becomuna/issues/134), coordinated through [issue #119](https://github.com/bryanhkelly/becomuna/issues/119). See [existing activation contract](../../../packages/database/schema/closure/curriculum-marketplace-api-activation.md) and [integration PR #139](https://github.com/bryanhkelly/becomuna/pull/139). This records the existing assignment, not a second implementation or intake.

## Outcome

Reuse native Programs, Commerce, Learning, Files and finance primitives for publication, distribution agreements, pricing, purchase, licensing, adoption, delivery and authorized correction. Register 0071 with generated model/schema, exact grants, 19 Commerce operations, OpenAPI and SDK. Preserve historical evidence and current license authorization. Do not activate live payments or payouts, expand restricted-audience policy, or introduce competing UI or APIs.

## Acceptance

Exact manifest and artifacts, fresh and upgrade/compiled catalog equivalence, restricted authorization and data integrity, SDK HTTP journey and both canonical CI jobs are required. Review and integrate through WS-00. Apply only accepted registered artifacts to owner-approved primary; independently reconcile ledger and grants.

## Current evidence

- PR #139 integrated migration 0071 and the 19 Commerce operations; the owner-authorized primary sequence through 0073 is independently ledger-verified. See [primary migration evidence](../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md).
- PR #144 passed both canonical jobs on exact head `5913e1d3711b93c351ff94b8751862659ffc1b09` ([run 49434492234](https://github.com/bryanhkelly/becomuna/actions/runs/49434492234)). The authenticated WS06 journey executed paid purchase, licensed Class delivery, signed file readback, learning evidence and partial/full refunds using synthetic provider evidence and an isolated storage fixture.
- Owner-directed merge to main `bd1ddbeb861a499804a45d2455d8fb6c681e025e` has an identical tree to that verified head. Independent review was not submitted. Post-merge main CI is separate. See [dated evidence](../log/2026-12/2026-12-14-curriculum-marketplace-paid-delivery.md).

- PR #153 passed both canonical jobs on exact head `07e4889f0f7f3000a1a55da58fb0be47b82ac79c` ([run 49473313675](https://github.com/bryanhkelly/becomuna/actions/runs/49473313675)). Owner-directed merge `ddcd1064149d50f1569bc2c91869041012e3a491` has an identical tree. Restricted purchase collection/detail rehearsal, disposable fresh/upgrade/compiled migration rehearsal, authenticated HTTP lifecycle and temporary generated SDK contract checks passed. Existing organization purchasing page now consumes registered marketplace and acquired-license SDK reads. Independent review was not submitted; targeted marketplace browser acceptance and post-merge main CI remain separate.

## Remaining work

Purchase collection/detail is registered as migration `0131-curriculum-purchase-readback` (applied to primary 2026-12-18 07:59 UTC) with the `listCurriculumPurchases` and `getCurriculumPurchase` routes in the canonical contract and generated SDK. Supplier settlement is migration `0134-curriculum-supplier-payouts` (product owner: Becomuna pays suppliers; applied to primary 2026-12-18 08:56 UTC). It covers buyer hosted checkout (`startCurriculumCheckout`), seller and supplier transfers through Stripe Connect, recovery by proportional reversal on later refunds and lost disputes, and the supplier statement (`listOrganizationSupplierTransfers`); see the [Commerce work record](COMMERCE.md). Marketplace Browse lists curriculum purchases and offers checkout; Sales and payouts in the Publisher hub offers invoicing and fulfillment, and shows the supplier share and the supplier statement. The Publisher hub also covers curriculum licensing between suppliers and distributors: listings (propose, accept, withdraw), supplier revenue shares (propose, decide), distribution rights (grant, revoke) and supplier payables (approve, reconcile, recalculate); see the [supplier screens log](../log/2026-12/2026-12-20-supplier-screens.md). Distribution-right and course-version reads are not yet available, and there are no Stripe refunds of curriculum purchases. Complete Brentwood consumer and deployed experience acceptance remain outstanding. Do not activate live financial or storage providers on the basis of disposable acceptance. No parallel UI or API.
