# Institutional order receipt

## Meaningful changes

WS-COMMERCE now maps the accepted institutional order to Brentwood RecordFacts. Preserve the original unit price and currency, quantity, status and all four references. Payment and fulfillment remain separate.

## Verification

The focused receipt test passed on Node 24.24.0, including a decimal beyond safe integer precision and a zero price. The helper and test typechecked against the generated SDK with TypeScript 5.9.3.

## Remaining work

Verify the authenticated page with an authorized buyer and a denied user. Check browser layout and persisted order readback. No database or SDK change.

## References

Base main `2434e42d4b25cd4d2dafbc54e81f38ad5b9851a7`. [Commerce domain](../../../product/COMMERCE-AND-FUNDING.md).
