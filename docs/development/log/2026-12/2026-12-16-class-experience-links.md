# Report cards and certificates open their class

## Meaningful changes

WS-PRODUCT-COHESION at `f8dea6e356aabc61786b97d2dafa61b07d40e3c4`. A report card grade now opens the class it already names. A learner opens `/learning/classes/:classId`. A guardian opens `/family/classes/:classId/grades`. A certificate with a class id uses the same destination. A certificate without a class id stays text.

No migration and no new API. The pages keep `DirectoryTable` and `Link`.

## Verification

`@becomuna/web` typecheck passed. The web workspace test run passed 153 tests, including `classExperienceLink`. `npm run docs:check` passed. The disposable browser regression does not open report cards or certificates.

## Remaining work

Both canonical CI jobs still need to pass on this revision. A person, program, and offering still have no record route.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
