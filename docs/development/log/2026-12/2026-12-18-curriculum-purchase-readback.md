# December 18, 2026 — Curriculum marketplace: purchase list and detail activated

WS-CURRICULUM-MARKETPLACE, owner-directed ("finish what's half built"). Migration `0131-curriculum-purchase-readback`, claimed on main first (04fded2d) and not applied to primary.

## Meaningful changes

- **Database:**
  - `0131-curriculum-purchase-readback` installs the staged read-only `becomuna_auth.read_curriculum_purchases` unchanged.
  - Its grants are execute for `becomuna_app` only, with no table grants, and the logical model is unchanged.
  - The wrapper guards the `0130-classroom-roster-departures` ledger row.
- **API:**
  - `listCurriculumPurchases` (`GET /api/v1/organizations/{organizationId}/curriculum-purchases`) and `getCurriculumPurchase` (`…/{orderId}`) are registered through the existing curriculum Commerce composition.
  - They are in the generated OpenAPI and SDK.
- **Scaffolding removed:**
  - The candidate SQL, the staging script and the rehearsal overlay are gone.
  - So are the test-only route wiring and the SDK rehearsal test that asserted the routes were absent.
  - The curriculum scenario now asserts the installed function wherever it is registered.

## Verification

All on disposable PostgreSQL 16:

- `db:verify` and `migrations:check` passed.
- Migration equivalence passed: fresh install, historical upgrade and compiled catalog match.
- `db:scenarios` passed. The staged curriculum lifecycle used the installed grants on all three catalogs, and the registered curriculum lifecycle passed on `becomuna_test_core` and the migrated chain.
- The route unit test and the API typecheck passed.
- The WS06 launch journey (API-E2E-08) passed. It covers paid and free orders, buyer and distributor readback, pagination and denial, served by the canonical application.

## Remaining work

- Primary application needs separate owner authorization.
- No web screen lists purchases yet.
- Outgoing supplier settlement and post-settlement recovery are still a proposal (see `curriculum-purchase-readback-activation.md`).

## References

- [Curriculum marketplace work record](../../work/CURRICULUM-MARKETPLACE.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
