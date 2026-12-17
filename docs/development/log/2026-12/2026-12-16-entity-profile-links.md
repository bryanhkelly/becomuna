# A program publisher opens its organization

## Meaningful changes

WS-PRODUCT-COHESION at `58dcaa7be7401807b6b98eac5be0c2d3b5c83e76`. The program catalog now opens `/organizations/:organizationId` from the publisher id the program already carries. The program id stays on the catalog because no program record route exists.

The work record now keeps five later concerns: canonical IANA time zones, server-side learner filtering, human-readable organization, class, and site labels, Brentwood record navigation, and a published Brentwood archive. Entity profiles stay ahead of search, calendar, communications, files, and activity.

No migration and no new API. The catalog keeps `DirectoryTable` and `Link`.

## Verification

`@becomuna/web` typecheck passed. The web workspace test run passed 152 tests, including `organizationRecordLink`. `npm run docs:check` passed. The disposable browser regression does not open the program catalog.

## Remaining work

Both canonical CI jobs still need to pass on this revision. A person, program, and offering still have no record route.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
