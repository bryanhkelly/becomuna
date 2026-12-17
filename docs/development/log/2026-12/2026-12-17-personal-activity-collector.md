# Mount the personal activity collector

Date: 2026-12-17. Committed directly to main at the owner's instruction. Work record: [session activity management](../../work/SESSION-ACTIVITY-MANAGEMENT.md).

## Meaningful changes

- **Migration 0108.** `candidates/product-activity-candidate.sql` is now `forward/0108-product-activity.sql`, the id reserved for product activity in the [primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md). It registers after `0113`, and its wrapper guards on the `0113-classroom-adult-departure` ledger row. The manifest is updated and `schema.sql` recompiled.
- **API.** `registerProductActivityRoutes` is registered in `apps/api/src/app.ts`: `POST /api/v1/me/activity-events` (`recordPersonalActivityBatch`) and `GET /api/v1/me/activity-events` (`listCurrentPersonalActivity`). The OpenAPI contract and SDK are regenerated.
- **Web.** `usePersonalActivityCollection` (`apps/web/src/lib/personal-activity-collection.ts`) mounts the existing activity runtime in `AuthenticatedShell`.
  - The scope follows the credential, grant and workspace through `scopeKey`.
  - Collection runs only in the person's own self context. The host policy `personalActivityCollectionAllowed` is explicit.
  - Batches go through the shared SDK. `activityDelivery` maps the response to accept, retry (429 after 60 seconds, 5xx and network errors) or discard (other 4xx).

## Verification

- The compiled schema loads into a disposable PostgreSQL 16 database with `product_activity_events` and the two functions.
- `compile_schema.py --check`, `contracts:check` and `sdk:check` pass.
- API and web typecheck and ESLint pass.
- Unit suites pass: API 320 and web 183, including the new `activity-delivery` test.

## Remaining work

- Not run: `db:migrate` on an isolated target, the `product-activity-round-trip` integration test, or a browser run.
- Primary application needs separate owner authorization.
- Follow-up done: My Activity now has a **This session** section that reads `GET /api/v1/me/activity-events` (25 most recent) with plain-language labels (`apps/web/src/lib/activity-labels.ts`) and a refresh button. The class-history Previous and Next buttons are tagged with the governed action identifiers. The web suite passes (184).

## References

- [Request session activity](2026-12-17-request-session-activity.md)
- [Account session migration 0101](2026-12-17-account-session-migration-0101.md)
