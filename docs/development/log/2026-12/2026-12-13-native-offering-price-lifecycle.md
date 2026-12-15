# Native offering price lifecycle

## Meaningful changes

Issue #134 / AR-13. Added canonical Commerce commands to publish an explicit free or paid price on an existing published offering version, schedule its activation, retire it by a one-way effective end, and page the publisher's price history. The existing prices/currencies tables are authoritative. No default price, new table, or parallel ledger. Requires authenticated self context, organization-wide finance authority, and exact publisher ownership. Currency minor units, numeric bounds, idempotent replay and immutable economic terms are enforced by the commands. Retirement does not mutate amounts or previously accepted purchase lines. The existing marketplace checkout evaluates the selected price's effective interval.

## Verification

Executed candidate publication and pricing functions and the combined restricted-role SQL regression in a disposable rollback transaction. The offering originates in native author/review/publish and offering publication commands. Free, paid and future-start prices, exact retries, changed price/expiry conflicts, precision/currency/negative amount rejection, page cursor, owner isolation and narrowed-workspace denial passed. Verified historical amounts and dates independently. Zero remaining prices, offering pins and orders; the unallocated candidate pricing signature was absent after rollback.

## Remaining work

The database contract is unallocated and private outside the disposable scenario. No new live API or SDK activation. The end-date constraint does not permit cancelling a future price before its start; no workaround was introduced. Immediate retirement uses null end-date when the price has already started; the new regression verifies scheduled retirement, not a later wall-clock checkout. Bilateral revenue-sharing agreement authoring/acceptance and full canonical API and application integration remain outstanding. Exact-head CI must verify the staged migration and complete regression suite. No primary writes.

## References

- [Issue #134](https://github.com/bryanhkelly/becomuna/issues/134)
- [Prior implementation](https://github.com/bryanhkelly/becomuna/commit/a61d35476f0ce51c2f946a36eec6129be7969441)
