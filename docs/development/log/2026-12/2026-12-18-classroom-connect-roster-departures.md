# December 18, 2026 — Classroom Connect: room roster departures

WS-CLASSROOM-CONNECT, owner-directed ("Fix roster departures"). Base: main `7580a5b6`. Written as `0129` and renumbered to `0130` because WS-CALENDAR allocated `0129` first.

## Meaningful changes

- **Migration `0130-classroom-roster-departures`** (function-only; the logical model is unchanged; guarded on the `0129-calendar-series-and-workspace-range` ledger row). `instruction_supervision_block_roster` returned only open presence. A learner who had left therefore read as expected again, and the roster's departed count was always zero. The roster now returns each learner's latest presence in the block. `on_site` is true only for an open presence; a departed presence keeps its id and arrival time. A new check-in becomes the latest presence. The signature, return type, eligibility, staff visibility and the 0119 departure rule are unchanged, so `CREATE OR REPLACE` keeps the existing grants. No API, OpenAPI, SDK or web change was needed: the web roster already maps a non-open presence to departed.
- **Compiled schema on main.** While verifying, the compiled schema failed to load at `calendar_feeds_one_active` ("relation does not exist"). The compiler emitted a forward-owned table's partial unique index before 0127 created the table, which is why main's `verify` job had failed since `c57123a3`. I wrote the same fix locally, but `8cbec991` landed it on main first, so this change uses main's compiler unchanged.
- **Tests:**
  - `class_age_policy.sql` asserts the roster keeps the departed presence, and that a new check-in becomes the single, open latest presence.
  - The `instruction-delivery` HTTP test now expects the departed presence id on the roster after check-out.
  - The browser regression expects "Departed" after a check-out and after a release.

## Verification

- `npm run db:scenarios`, `npm run db:migration-equivalence` and `npm run db:verify` passed against local disposable PostgreSQL 18. These ran with the compiler fix in place (mine, equivalent to `8cbec991`).
- The `instruction-delivery` HTTP integration tests passed 2/2.
- `npm run test:browser` passed locally on the production build with migrations through 0130: 10 personas, 51 destinations, 167 persona-route checks.

## Remaining work

- Applied to primary `becomuna_v1` on the owner's instruction; see [Primary application of 0130](2026-12-18-primary-0130.md).
- Canonical CI (`verify` and `browser-regression`) on the pushed revision is the acceptance record.

## References

- `packages/database/schema/forward/0130-classroom-roster-departures.sql`
- `packages/database/schema/scenarios/class_age_policy.sql`
- `apps/api/tests/integration/instruction-delivery.test.ts`
- `scripts/web-browser-regression.mjs`
- [WS-CLASSROOM-CONNECT work record](../../work/CLASSROOM-CONNECT.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
