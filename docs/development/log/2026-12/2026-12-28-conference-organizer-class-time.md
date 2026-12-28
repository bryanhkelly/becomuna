# No conference while its teacher has class

Date: 2026-12-28. Issue: #40. Migration: `0233-conference-organizer-class-time`. Base: 0232 on main.

## Meaningful changes

- `create_conference_slot` refuses a slot during a class session the organizer staffs as teacher, instructor, facilitator or assistant.
- `book_conference` refuses a booking when the organizer was given a class session at that time after offering the slot. Cancelling the session frees the slot again.
- Conference overlap refusals, including those of 0223, now say what is in the way (`apps/api/src/foundation/errors.ts`).

The learner's own classes do not block a conference, and scheduling a class session is never refused because of one.

## Verification

Before registration, on the 0229 baseline: `reference-workflows.test.ts` failed at REF-05c without the change and passed with it, and `db:scenarios`, including migration equivalence, passed. API-E2E-06 offered its conference during the teacher's own seeded class; its times moved and its assertions did not change.

The product owner directed merging without waiting for the full checks. The other API integration files and the browser regression were not run on this change before the merge; the checks on main cover them.

## Remaining work

- A conference already booked when its teacher is given a class at that time stays booked, and nobody is told.
- Professional scheduling (#39) is not covered.

## References

- Issue #40
- [Migration](../../../../packages/database/schema/forward/0233-conference-organizer-class-time.sql)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
