# Personal appointments stay off community events

## Meaningful changes

Implementation `a75044e5e3f10a19efae62b24b00580fa3f42d1a` on main `7a90fa7654dc5860bbe388f684d6f233b5f8e45e`. My Calendar labeled every non-class row as a community event and linked it to My Events. A personal appointment from migration 0073 is source `personal`. It is now labeled Personal appointment and opens `/me/calendar/events/{eventId}`. Class sessions still open My Activity. Community registrations still open My Events.

The appointment page reads `GET /api/v1/me/calendar/events/{eventId}`. An invitee on a scheduled appointment that has not ended can accept, mark tentative, or decline through the existing response route. Organizers stay accepted and have no reply control. The page states that the record is not a community event and is not attendance.

Period counts no longer discard the month when a personal row is present, and they no longer fold that row into the community total. The headline count is class sessions plus community events. Personal appointments have their own count and stay in the evidence table. An unknown source, an incomplete read, or a duplicate id still yields no count.

No migration, no new API, and no change to the workspace calendar read.

## Verification

`@becomuna/web` typecheck passed. `npm test -w @becomuna/web` passed, including personal-calendar labels and destinations, period counts with a personal row, and the appointment route in the workspace catalog. `npm run docs:check` passed. Authenticated browser coverage of My Calendar and the appointment reply is not in this slice: the disposable browser regression does not sign in and open a personal appointment.

## Remaining work

Both canonical CI jobs still need to pass on this revision. The workspace calendar and the account calendar remain separate reads. Creating an appointment, room exclusion, and the scalar calendar-child reads are outside this slice.

## References

- [Universal account participation](../../../application/UNIVERSAL-ACCOUNT-PARTICIPATION.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Development coordination](../../README.md)
