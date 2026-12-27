# Public offering presentation parity

## Meaningful changes

The unbound Becomuna public catalog now derives its price label from exact scaled decimal amounts, not the first result in an API array. Equal prices, zero-price options and multiple currencies follow the same presentation semantics as the Website Templates candidate without changing the installed renderer bundle or any registry/pin. Malformed prices produce a neutral pricing-options instruction rather than an unsupported discount. The fallback list and schema.org output share one offering query, and structured links use the configured application origin on tenant-owned domains. The existing validated offering destination helper is shared by visible and structured links.

## Verification

Eight focused Node tests passed using current helper source and existing installed dependencies; seven representative valid price cases matched the actual Website Templates candidate binding exactly. Full exact-revision lint, build, browser and API acceptance remain required. No generated contracts, migration, production renderer or package version changed.

Base candidate: `a8f203b6bb2ae415ef5a5caa63e828408b687b09`. Related Website Templates candidate: `25143462e9e93e7bfbf12c52f4a2187c46299097`.

## Remaining work

Full lint, build, browser and API acceptance on the exact integration revision, adoption of the related Website Templates candidate, and independent review.

## References

- [Application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
