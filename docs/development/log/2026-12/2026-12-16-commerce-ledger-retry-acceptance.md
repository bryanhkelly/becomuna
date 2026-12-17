# Commerce ledger retry and fulfillment recovery acceptance candidate

## Meaningful changes

Baseline: `a830c3edbd74d538141056c6bc563d87e681a685` (main). Independent of payment transport PR #205; no runtime, schema, SDK or provider configuration changes.

Extend API-E2E-10 with simultaneous identical purchase requests, persisted single-line readback, negative duplicate provider-event and applied-evidence mutation fixtures, refusal of premature paid fulfillment with no fulfillment row, then simultaneous recovery using the same fulfillment key after complete allocation. Require identical entitlement and fulfillment IDs and one persisted fulfillment. Correct the free-purchase invoice lookup to use the actual order-line reference. The provider evidence fixtures remain synthetic and owner-seeded; commands use the restricted API runtime.

## Verification

Run 49859532119 exposed a single dollar delimiter in the PostgreSQL negative fixture. The corrected block uses a named dollar quote. Recheck the unchanged integrity assertions in disposable CI.

Source inspected. Initial canonical verification run 49858700639 stopped at documentation validation; corrected this log to satisfy the existing format. Re-run required. Browser regression and independent review remain separate gates.

Prior scoped verification: both canonical jobs `verify` and `browser-regression` passed for commit `a8c64e0b76e704be41b2d68b8d28fc0f958bf1ff` in [run 49922876972](https://github.com/bryanhkelly/becomuna/actions/runs/49922876972). The integrated candidate combines both slices with main `8ef779431173f5a750a75eb6f076751b04e82043`; its exact-revision checks and independent acceptance remain outstanding.

## Remaining work

No claim of webhook ingestion, live payment processing, cross-tenant merchant binding, migration acceptance or production readiness. No production database writes. Use the existing financial evidence model and an authorized transaction boundary. The current compiled schema already pins requested_deployment_id and rejects changed deployment on personal, guardian and institutional purchase replay; earlier inspection of historical 0010 alone was incomplete. Verify installed migration ledger separately.

## References

- [PR #208](https://github.com/bryanhkelly/becomuna/pull/208)
- [Initial verification run](https://github.com/bryanhkelly/becomuna/actions/runs/49858700639)
- [API-E2E-10](../../../../apps/api/tests/integration/commerce-lifecycle.test.ts)
