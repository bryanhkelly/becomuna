# December 17, 2026 — Commerce: inclusive tax and checkout policies

WS-COMMERCE, owner-directed ("make the recommended updates").

## Meaningful changes

- **Stripe Checkout:**
  - Shows a merchant-of-record notice, plus refund policy and support links when configured.
  - `STRIPE_AUTOMATIC_TAX=inclusive` enables Stripe Tax with `tax_behavior=inclusive`. The total equals the invoice, so the payment readback and allocation rules are unchanged.
  - `STRIPE_REQUIRE_TERMS=1` requires terms of service consent.
  - Invalid flag values fail startup.
- **Prices response:** `listDeploymentPurchasePrices` now returns `policies` (terms, refund policy and support URLs, or null when online payment is not configured). OpenAPI and SDK were regenerated.
- **Purchase panel:** for paid prices, shows the merchant-of-record line and the policy links.
- **Docs:** RUNTIME-CONFIGURATION documents the settings and the reconciliation job. No migration.

## Verification

- `payment-provider.test.ts` and `payment-worker.test.ts` passed 23/23. The new test covers the default form, inclusive tax and consent fields, policy links in the submit message, a refused non-https policy URL and a refused tax mode.
- API and web typecheck passed; contracts and SDK are current.

## Remaining work

- The owner must publish the policy documents and set the URLs, and register for Stripe Tax before enabling it.
- Exclusive tax is intentionally unsupported.
- Policy links do not yet appear on the receipt page.

## References

- [Commerce work record](../../work/COMMERCE.md)
- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
