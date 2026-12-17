# Rooms cannot be double-booked in the database

## Meaningful changes

WS-CALENDAR slice 1 on branch `claude/youthful-bohr-u4x5ai`, based on main `6bf4ae8`. Candidate migration `0102-room-reservation-exclusion` adds `resource_reservations_space_no_overlap`, a GiST exclusion constraint. Held or confirmed reservations of one space cannot overlap in time. Intervals are half-open, so back-to-back bookings stay allowed. Released and cancelled reservations are ignored.

The reserve and reschedule commands already checked this rule and locked the space, and they still report the conflict first. The constraint makes the rule hold for every writer. The upgrade refuses to run when active reservations already overlap, so primary data must be clean before it applies.

The API now maps PostgreSQL exclusion violations (`23P01`) to the existing 409 `conflict` error instead of a 500. This also covers the schema's other exclusion constraints. There is no new route and no OpenAPI or SDK change.

Changed artifacts:

- The logical model declares the constraint. The schema was recompiled.
- The migration has a forward artifact, a wrapper that requires the frozen 0096 ledger row, and a manifest entry.
- `verify_schema.py` lists the constraint's partial index next to the other predicated exclusions.
- `scenarios/room_reservation_exclusion.sql` is registered in `run_scenarios.py`.

## Verification

Local only, on disposable PostgreSQL 18.7 with Node 24.22.1 and npm 11.19.1.

Passed:

- `db:verify`
- `db:apply`
- The full `db:scenarios` suite, including the new scenario. With the constraint dropped, the new scenario fails on its first check.
- The launch source redaction rehearsal and the reporting fresh and upgrade scenarios.
- `db:migrate` through 0097, then the synthetic seed.
- `db:migration-equivalence`
- The upgrade cases: the wrapper refused an existing overlap and changed nothing, applied once the overlap was released, then refused a second run.
- API unit tests (310 of 310)
- `status:repo`, `foundation:check`, `contracts:check`, `sdk:check`, `architecture:check`, `lint`, `format`, `typecheck`, `brentwood:check` and `brentwood:test`

Not run: the API integration run was stopped before it finished, at the product owner's direction to stop testing. Canonical CI has not run on this revision.

## Remaining work

- WS-00 must allocate the 0097 number.
- Both canonical CI jobs, merge to main, and separately authorized primary application remain.
- Slices 2–6 of [WS-CALENDAR](../../work/CALENDAR.md) follow.

## References

- [WS-CALENDAR](../../work/CALENDAR.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Room reservation exclusion migration](../../../../packages/database/schema/forward/0102-room-reservation-exclusion.sql)
- [Development coordination](../../README.md)
