# Curriculum commerce API activation

The candidate registration module is `apps/api/src/modules/commerce/curriculum-routes.ts`.
It is deliberately not called from the composition root yet. The existing Commerce
module remains the owner. The implementation adds nineteen candidate operations:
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
- publishOfferingPrice
- retireOfferingPrice
- listOfferingPrices
- proposeCurriculumRevenueShare
- decideCurriculumRevenueShare
- listCurriculumRevenueShares
- listCurriculumSupplierPayables
- accrueCurriculumSupplierPayable
- reviewCurriculumSupplierPayable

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
Supplier payable review and explicit unpaid refund correction are implemented in the candidate. Payout execution, paid-payable recovery and restricted audience remain separate policy-dependent work. No new client transport or manually edited generated SDK.

Native pricing and bilateral commercial routes use the same candidate Commerce module, common organization transaction, exact SQL signatures, decimal-string money, and canonical page cursor. The three marketplace collections permit the 101-row internal lookahead for a 100-item page. No new composition root, test-only API or manually authored SDK. Programs publication repository and service now accept optional ordered courseVersionIds through the existing method. The legacy 12-argument SQL signature is used for absent values; the 13-argument signature is used when supplied. The existing HTTP request schema remains unchanged until coordinated activation; add the optional nonempty unique UUID array to that schema, then regenerate contracts. Do not advertise it before the SQL signature and precise grant exist.

The exact proposed runtime grant set is authored in `curriculum-marketplace-runtime-grants.sql`. The existing staging compiler now appends these grants only in the disposable rehearsal copy, then checks all twenty signatures, private helper denials, PUBLIC denial and lack of direct table writes on fresh, upgraded and compiled catalogs. This is not production registration or a runtime grant on main.
