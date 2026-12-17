# Credential grants open their class

## Meaningful changes

WS-PRODUCT-COHESION at `60e97376fce6a8607bfffa987680ae11ab1574bc`. A learner credential grant on People and access now opens the class it already names at `/classes/:classId`. The learner name and the authorized staff member stay text because a person still has no record route.

No migration and no new API. The directory keeps `DirectoryTable` and `Link`.

## Verification

`@becomuna/web` typecheck passed. The web workspace test run passed 154 tests, including `classRecordLink`. `npm run docs:check` passed. The disposable browser regression does not open credential grants.

## Remaining work

Both canonical CI jobs still need to pass on this revision. A person, program, and offering still have no record route.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
