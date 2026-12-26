# Calendar recommendations except the shared reading layout

## Meaningful changes

- A new appointment or organization event cannot start in the past. Moving a start is refused when the new start is no longer ahead. An appointment whose start has already passed stays readable and can still be corrected or cancelled. Migration `0189-personal-calendar-invitees-and-future-starts` is registered, release-first, and not applied to primary.
- The organizer can add or remove a personal-appointment invitee from the calendar panel and the appointment page, up to 25 invitees. The operations are `inviteMyCalendarEventPerson` and `removeMyCalendarEventInvitee`.
- Create and edit forms show field errors for an invalid interval and a past start. Organization event create, reschedule and series change use the same past-start check.
- The web app pins a local pack of Brentwood `7d6a26559fbcaa16c6f50da836de7746c581b586`, SHA-256 `74662a3c93b482583f8bc42183f6b03dca735c50c56776e315c7930a14ee3164`. That revision includes the month-day plus and the calendar create, chip, search and reply presentation. The panel and the page keep their separate reading and editing layouts.
- A future selected day offers a 9:00 start, or the next hour when today is already past 9:00. Changing the create form's start date keeps that day in view. Invitee search shows the count against 25. Related to stays closed until opened, then shows as a removable row.

## Verification

- The API build, contract generation and SDK generation succeeded. The web typecheck passed against the new pin.
- Canonical `verify`, `browser-regression`, the full test suite and disposable database scenarios were not run, on the product owner's direction to skip verify and the full tests.
- Migration `0189` was not applied to primary.

## Remaining work

- Coordinator acceptance of the Brentwood pin and of migration `0189`.
- Release the API before applying `0189` to primary.
- Canonical `verify` and `browser-regression` on the revision that adopts this change.
- The authenticated calendar still needs a browser pass against a running app.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
