# Commerce curriculum marketplace purchase consumer

## Meaningful changes

Baseline `a830c3edbd74d538141056c6bc563d87e681a685` (main). Connect the existing marketplace listing and price IDs to the existing generated SDK purchase mutation, with organization-only headers, shared scoped mutation lifecycle and explicit confirmation. The server remains authoritative for organization-wide finance permission, eligibility and immutable commercial terms. Show returned order facts, not payment or license success. Do not call fulfillment or activate deferred purchase reads.

## Verification

Source inspection and authored unit tests; canonical CI, browser exercise and independent acceptance remain required. No provider, schema, SDK, design-system package or production changes.

## Remaining work

Retry retains the same request key while the listing control remains mounted. Navigation, reload and cross-session recovery remain open; no durable checkout acceptance is claimed. The current compiled schema already pins requested_deployment_id and rejects changed deployment on personal, guardian and institutional purchase replay; do not duplicate the correction or modify historical migrations. Verify installed migration ledger separately.

## References

- [PR #210](https://github.com/bryanhkelly/becomuna/pull/210)
- [Marketplace directory](../../../../apps/web/src/components/curriculum-marketplace-directory.tsx)
- [Marketplace purchase tests](../../../../apps/web/tests/curriculum-marketplace-purchase.test.ts)
