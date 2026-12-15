# December 15, 2026 — Website draft compilation from persisted Launch brief

## Meaningful changes

Moved versioned website definition compilation to the API (`website-authoring.ts`). Added `createWebsiteRevisionFromBrief` so public website content is built server-side from the persisted `website_brand` brief, registered template contract and generation readiness checks—not duplicate browser form fields or static JSON fixtures. Updated Website & Brand UI to require a Launch Studio link (`launchId`) and call the new route. Removed web-only `buildVersionedWebsite` tests in favor of API tests.

## Verification

`npm run build:api` succeeds. `apps/api` `website-authoring` tests pass 3/3. OpenAPI/SDK regenerated with `createWebsiteRevisionFromBrief`. `npm run format` passes on touched files.

## Remaining work

M2 registry template install; M3 end-to-end disposable-database scenario with brief → compile → preview → publication. Legacy non-versioned revision form still accepts operator-authored content blobs until migrated to brief-bound compilation.

## References

- [Launch milestones](../../intake/launch-studio/MILESTONES.md)
- `apps/api/src/modules/launch/website-authoring.ts`
