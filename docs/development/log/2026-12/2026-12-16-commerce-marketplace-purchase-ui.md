# Commerce curriculum marketplace purchase consumer

## Meaningful changes

Baseline `a830c3edbd74d538141056c6bc563d87e681a685` (main). Connect the existing marketplace listing and price IDs to the existing generated SDK purchase mutation, with organization-only headers, shared scoped mutation lifecycle and explicit confirmation. The server remains authoritative for organization-wide finance permission, eligibility and immutable commercial terms. Show returned order facts, not payment or license success. Do not call fulfillment or activate deferred purchase reads.

## Verification

Run 49861563512 exposed an import of browser configuration from the pure purchase helper. The directory now owns the scoped SDK call. Six focused web tests passed with Node 24.24.0 without an API URL.

Source inspection and authored unit tests; canonical CI, browser exercise and independent acceptance remain required. No provider, schema, SDK, design-system package or production changes.

Prior scoped verification: both canonical jobs `verify` and `browser-regression` passed for commit `1cd4d9511fcd3a9613c143cad35db9cf9e647eeb` in [run 49922869177](https://github.com/bryanhkelly/becomuna/actions/runs/49922869177). The integrated candidate combines both slices with main `8ef779431173f5a750a75eb6f076751b04e82043`; its exact-revision checks and independent acceptance remain outstanding.

## Remaining work

Purchase recovery now retains an opaque request UUID and price fingerprint under a hashed API/actor/organization/listing namespace in browser storage. Web Locks serializes key reservation across tabs. Missing secure storage, invalid records and changed price fail closed. No credentials or receipt data are persisted. Same-browser reload and reauthentication can replay the same command; cross-device recovery, cleared storage, withdrawn listings and repeat purchase after a completed order require authorized server readback. No durable checkout acceptance is claimed. The current compiled schema already pins requested_deployment_id and rejects changed deployment on personal, guardian and institutional purchase replay; do not duplicate the correction or modify historical migrations. Verify installed migration ledger separately.

## References

- [PR #210](https://github.com/bryanhkelly/becomuna/pull/210)
- Marketplace directory (since replaced by [the Marketplace cards](../../../../apps/web/src/components/marketplace-cards.tsx))
- [Marketplace purchase tests](../../../../apps/web/tests/curriculum-marketplace-purchase.test.ts)

- [Request recovery tests](../../../../apps/web/tests/marketplace-request-recovery.test.ts)
