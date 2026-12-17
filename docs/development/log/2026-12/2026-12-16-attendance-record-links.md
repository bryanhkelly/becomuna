# Attendance rows open existing records

## Meaningful changes

WS-PRODUCT-COHESION at `7c12b03284cf50a94dbfe34a34a0a090e1b48a54`. A site session attendance row now opens the class it already names. That learner opens official daily attendance and issued records. A teaching workspace also opens class curriculum. An instructional workspace also opens the session and that session's support page. Official daily attendance opens the same learner records. Daily attendance still has no class id, so a daily row does not open a class. Registrar placements still have no person id.

No migration and no new API. Brentwood `RelatedRecords` stays inside the administrative record pages. These rows keep `DirectoryTable` and the existing record links.

## Verification

`@becomuna/web` typecheck passed. `npm test -w @becomuna/web` passed, including `siteSessionRecordLinks` and the roster render test. `npm run docs:check` passed. Authenticated browser coverage of these new links is not in the disposable browser regression, which records session attendance on the facilitator session page.

## Remaining work

Both canonical CI jobs still need to pass on this revision. A later slice can connect registrar placements once the enrollment read includes a person id.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
