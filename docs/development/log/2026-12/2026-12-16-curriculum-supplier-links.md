# Curriculum listings open their organizations

## Meaningful changes

WS-PRODUCT-COHESION at `892dfbd0d9bbc6e58fb24d0004213e275610cfd3`. A curriculum marketplace listing now opens the supplier organization and the distributor organization it already names. An acquired license opens the supplier organization. Both ids are organization records.

No migration and no new API. The directory keeps `Link`.

## Verification

`@becomuna/web` typecheck passed. `npm run docs:check` passed. The disposable browser regression does not open purchasing.

## Remaining work

Both canonical CI jobs still need to pass on this revision. A person, program, and offering still have no record route.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
