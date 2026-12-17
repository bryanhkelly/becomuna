# Commerce Stripe connected-account transport boundary

## Meaningful changes

Baseline `8ef779431173f5a750a75eb6f076751b04e82043`. Reuse the existing dormant Stripe adapter and configuration loader, validating the optional connected account with the same identifier rule as the signed webhook scope. Capture the account in the adapter instance and forward it on all checkout, payment and refund operations; platform behavior is unchanged. No request-controlled account, provider activation, schema, OpenAPI, SDK or UI change.

Integrated verified Commerce ledger and marketplace changes on `125a9191dc34562d9d4d272ee55d74485833970a` without overlapping files. Fresh full CI required for this combined revision.

## Verification

Authored focused synthetic transport tests for malformed or incomplete configuration, platform header absence, all four connected-account operations and immutable per-instance scope. Node 24.24.0 TypeScript syntax parsing and positive/negative account-identifier checks passed locally; complete transport suite and exact canonical CI still required before integration. No external Stripe operation or production write; merchant ownership, trusted tenant resolution, durable ledger binding and operational acceptance remain separate.

## Remaining work

Complete exact-head canonical verification and independent review. Coordinate trusted tenant-to-merchant resolution, durable provider-account binding and signed receipt processing before enabling external payments. No new migration or production payment action in this slice.

## References

- [Stripe connected account API authentication](https://docs.stripe.com/connect/authentication)
- [Commerce work record](../../work/COMMERCE.md)
- `apps/api/tests/payment-provider.test.ts`
