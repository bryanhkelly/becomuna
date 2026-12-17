# Personal events open their organization

## Meaningful changes

WS-PRODUCT-COHESION at `3cbb0a9683e9b076b81a535fd077f4b8544ee0e7`. My Events, My Calendar, and the personal calendar report now open the organization a row already names. The workspace calendar has no organization id on its events, so those rows stay as they were.

No migration and no new API. The pages keep `Link` and `DirectoryTable`.

## Verification

`@becomuna/web` typecheck passed. `npm run docs:check` passed. The disposable browser regression does not open My Events or My Calendar.

## Remaining work

Both canonical CI jobs still need to pass on this revision. A person, program, and offering still have no record route.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
