# Curriculum commerce API activation

The candidate registration module is `apps/api/src/modules/commerce/curriculum-routes.ts`.
It is deliberately not called from the composition root yet. The existing Commerce
module remains the owner. The implementation adds ten candidate operations:
- listCurriculumMarketplace
- listAcquiredCurriculum
- listManagedCurriculumListings
- grantCurriculumDistributionRight
- revokeCurriculumDistributionRight
- proposeCurriculumDistribution
- acceptCurriculumDistribution
- withdrawCurriculumListing
- submitCurriculumPurchase
- fulfillCurriculumPurchase

Organization ID is explicit in the path and must match any explicit selection.
Operation or site selection cannot broaden to organization-wide commands. SQL
also checks the selected organization for records whose owner is inferred
(acceptance, fulfillment, supplier accrual). Existing invoice/allocation/refund
and Files paths are reused, not duplicated.

The candidate route test registers routes only in an isolated Fastify instance.
It tests pre-database workspace and idempotency-header rejection; it is not an
HTTP persistence or SDK acceptance test. Local checkout is unavailable because
the execution container cannot resolve GitHub; canonical CI is required.

Before activation: WS-00 must register the coordinated model/forward migration,
expose only approved SQL functions to the application role, update the access
registry, integrate the registration in the existing Commerce module, regenerate
OpenAPI and SDK with the repository commands, and execute real restricted HTTP
journeys. Do not register endpoints with missing migration or missing grants.
Supplier payout, earning approval and restricted audience remain separate
policy-dependent work. No new client transport or manually edited generated SDK.
