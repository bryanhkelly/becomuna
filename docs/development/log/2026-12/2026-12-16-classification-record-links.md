# Classification and affiliation records open existing organizations and sites

## Meaningful changes

WS-PRODUCT-COHESION at `3399cab306a0252e57b32200cd3555081d1aaa2b`. A classification record now opens the organization or site it already names, using the record name. An affiliation opens an organization source or target. Operation and network records stay text because they have no record route. The entity id stays visible beside the name.

No migration and no new API. Both directories keep `DirectoryTable` and `Link`.

## Verification

`@becomuna/web` typecheck passed. The web workspace test run passed 152 tests, including `institutionalScopeLink`. `npm run docs:check` passed. The disposable browser regression does not open classification or affiliations.

## Remaining work

Both canonical CI jobs still need to pass on this revision. A person, program, and offering still have no record route.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
