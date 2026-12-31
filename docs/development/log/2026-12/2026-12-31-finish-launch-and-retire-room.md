# Finishing a launch and retiring a room

Date: 2026-12-31. Replacing test fixtures showed two states nothing in the product could reach: a finished launch and a retired room. The product owner directed: "Yes, build the missing launch and room actions first". Based on main at `646c144a`, after the test setup commits on the same branch.

## Meaningful changes

- **Migration `0286-finish-launch-and-retire-room`.** Adds functions and one trigger, and changes no rows. The trigger acts only on retired rooms.
- **Finish a launch (`finishSiteLaunch`).** The people who run a site's launch finish it once the launch approval is in force and every launch task is done. It then takes no more changes and the site may start another launch. The current launch read also names the latest finished one.
- **Retire a room (`retireSpace`).** An organization administrator retires a room once no booking ahead holds it. Bookings are never cancelled or moved for them. Past bookings keep the room, and a session that was never held can't be moved forward into it. A site with an in-person room can now move online.
- **Screens.** The launch overview has "Finish the launch"; afterwards its answers are read-only, except that private source text can still be removed, and the guided studio's address leads there. Site settings lists "Rooms you no longer use" and still links to a finished launch's answers. Both use existing Brentwood slots.
- **Refusals** say what to do first: ask for approval, complete the tasks, or move the bookings.

## Fixtures replaced

`my-sites` finished a launch and `site-setup-details` retired a room by writing the row. Both now send the request. Neither writes anything directly any more, and their ceilings are gone.

## Verification

- `launch-and-room-actions.test.ts` covers both on a disposable PostgreSQL 16: accepted, repeated and simultaneous requests, one audit record each, a missing approval, an open task, a booked room, a past session moved into a retired room, another organization, an unknown id, and that neither can be used afterwards.
- `launch-and-room-actions.test.tsx` covers both screens, including that a refusal's reason is shown.
- In a production web build against a disposable API, a founder was refused without approval, finished the launch once approved, retired the room, and saw both results.
- At integration the full API suite (150 tests), the full browser regression (10 personas, 60 destinations, 222 checks) and the unit tests (web 759, API 505) passed. `db:apply` first failed because `verify_schema.py` did not list the new trigger; it does now, and the check passes. `0286` was applied to primary at 2026-12-31 05:27:57 UTC, before this release (register).

## Limitations

- A finished launch does not reopen and a retired room does not come back; both would need their own rule.
- Finishing does not require a published website or open enrollment. The overview still lists those as blockers.
- Site history does not list either action, though both are audited.
- Retiring starts from the site settings overview. A button in the Rooms and spaces table needs a Brentwood change.

## Remaining work

- [Test setup through the API](2026-12-31-test-setup-through-the-api.md) continues with `launch-workflows`.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
