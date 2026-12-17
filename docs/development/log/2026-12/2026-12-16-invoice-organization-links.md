# Invoices open their organizations

## Meaningful changes

WS-PRODUCT-COHESION at `cf1f718316be14e626e60d78ce9ec368d140cc72`. An organization invoice now opens the issuer organization it already names. When the payer is an organization, that name opens the payer organization. The invoice state still opens the invoice. A payer who is only a person stays text. The invoice detail uses the same issuer and payer organization destinations. The detail response has no payer name, so that link reads Organization.

No migration and no new API. The page keeps `Link`.

## Verification

`@becomuna/web` typecheck passed. `npm run docs:check` passed. The disposable browser regression does not open billing.

## Remaining work

Both canonical CI jobs still need to pass on this revision. A person, program, and offering still have no record route.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
