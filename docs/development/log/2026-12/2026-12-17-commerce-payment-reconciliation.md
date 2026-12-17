# December 17, 2026 — Commerce: payment reconciliation and alerts

WS-COMMERCE, owner-directed ("make the recommended updates").

## Meaningful changes

- **Migration `0113-commerce-payment-reconciliation`** adds two worker-only reads, neither executable by the application or PUBLIC:
  - `provider_recorded_payments`: which provider payment references are in the ledger.
  - `provider_payment_health`: signals for unallocated settled money, paid but unfulfilled purchases, refunds pending over 48 hours, settled refunds not reconciled after 24 hours, and disputes needing a response.
- **Provider:** `listSucceededPayments` pages Stripe payment intents created since a time, keeping only succeeded ones with a Becomuna order.
- **Worker:** `reconcileProviderPayments` records each missed payment through `applyPaymentEvent`, the same readback and terms check as the webhook, with event id `reconcile_<pi>`. It then runs fulfillment recovery and reads the health signals.
- **Job:** `payments:reconcile` (`apps/api/src/payment-reconciliation.ts`) writes a JSON report and exits 2 on an alert. It optionally posts a summary to `PAYMENT_ALERT_WEBHOOK_URL`.
- **Repository scope:** the worker repository is now bound to an explicit provider account (`paymentWorkerScope`).

## Verification

- `npm run db:apply` and `npm run db:migration-equivalence` passed locally.
- `payment-worker.test.ts` and `payment-provider.test.ts` passed 22/22. They cover the missed-payment recording, the quiet pass, refused payments reported as unresolved, and listing pagination and filters.
- `commerce-hosted-checkout.test.ts` passed on disposable PostgreSQL. It covers:
  - a paid order whose webhook never arrived, recorded and fulfilled by reconciliation;
  - a repeat pass that changes nothing;
  - a mismatched payment reported as unresolved;
  - an open dispute reported as a signal;
  - the application role denied the health read.

## Remaining work

- Not applied to primary; needs owner authorization.
- Scheduling the job and setting the alert webhook are deployment tasks.
- The listing reads at most 1,000 payment intents per pass.

## References

- [Commerce work record](../../work/COMMERCE.md)
- `apps/api/src/payment-reconciliation.ts`
