# Enrollment placements open their deployment

## Meaningful changes

WS-PRODUCT-COHESION at `3d5f4fbcf4ddfd698ad557c8780901e241fc6a4f`. Admissions placements and the registrar placement list now open `/deployments/:deploymentId` from the deployment id the enrollment already carries. The class directory uses the same destination. The enrollment id stays text because no enrollment detail route exists.

No migration and no new API. Both lists keep `DirectoryTable` and the existing `Link`.

## Verification

`@becomuna/web` typecheck passed. The web workspace test run passed 150 tests, including `deploymentRecordLink`. `npm run docs:check` passed. The disposable browser regression does not open the admissions or registrar placement lists.

## Remaining work

Both canonical CI jobs still need to pass on this revision. Family placements stay on the guardian class, study-group, and message routes.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
