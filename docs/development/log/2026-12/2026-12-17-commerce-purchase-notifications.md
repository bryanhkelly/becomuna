# December 17, 2026 — Commerce: purchase and refund notifications

WS-COMMERCE, owner-directed ("make the recommended updates").

## Meaningful changes

- **Migration `0115-commerce-purchase-notifications`:**
  - Trigger `notify_purchase_fulfilled` on `purchase_fulfillments`: an active entitlement fulfillment of a personal purchase notifies its buyer (`workflow`, event `purchase.fulfilled`).
  - Trigger `notify_purchase_refunded` on `refunds`: a refund that becomes settled notifies the buyer once (event `purchase.refunded`).
  - Ids are deterministic and payloads carry ids only.
  - `notification_email_purpose` maps both events to `purchases`; `notification_email_title` adds "Purchase complete" and "Refund issued". Every earlier branch is kept.
- **SDK vocabulary:** adds the types `purchase_fulfilled` and `purchase_refunded` (Commercial category, routine) and the email purpose `Commercial: purchases`. The SDK test reads the latest purpose and title definitions and checks that earlier titles survive.
- **Web:** both notifications open My purchases ("View purchases"). Notification preferences now offer Commercial email.
- `verify_schema.py` expects the two new triggers, and the 0114 calendar trigger that main had omitted, which made `db:apply` fail.

## Verification

- `npm run db:apply` and `npm run db:migration-equivalence` passed locally.
- SDK `notifications.test.ts` passed 12/12.
- `commerce-hosted-checkout.test.ts` asserts the fulfillment notification and its ids-only payload. `commerce-lifecycle.test.ts` asserts one refund notification per settled refund to the buyer.
- `reference-workflows.test.ts` passed 17/17.
- The web typecheck passed.

## Remaining work

- Not applied to primary; needs owner authorization.
- Email requires the Commercial preference on and the communications worker configured.
- Guardian and institutional purchases do not notify yet.

## References

- [Commerce work record](../../work/COMMERCE.md)
- `packages/database/schema/forward/0115-commerce-purchase-notifications.sql`
