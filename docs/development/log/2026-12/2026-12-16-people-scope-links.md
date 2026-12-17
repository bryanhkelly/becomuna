# Institutional assignment scopes open existing records

## Meaningful changes

WS-PRODUCT-COHESION at `6e6f87139d7f8a28d95b7d1ba4dbae9a8cae4697`. Organization people and role assignments now open the organization, class, or site the scope already names. A site scope uses the organization already open on the people page. Operation and network scopes stay text because they have no record route. The person id stays text.

No migration and no new API. Both directories keep `DirectoryTable` and the existing `Link`.

## Verification

`@becomuna/web` typecheck passed. The web workspace test run passed 151 tests, including `institutionalScopeLink`. `npm run docs:check` passed. The disposable browser regression does not open the people directory.

## Remaining work

Both canonical CI jobs still need to pass on this revision. Conference bookings still show a learner id, and that page is shared by family and staff.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
