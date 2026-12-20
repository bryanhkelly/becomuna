# Editable appointments and a standard event panel

Product owner reported on 2026-12-20, with a screenshot of an appointment that ran December 6 to December 16: "i should be able to edit the event details. come on. this is 101", and "the right rail for events could be so much better. better ui/ux more standard."

## Meaningful changes

- **Cause.** The appointment page hid every command once an appointment's end had passed, and `change_my_calendar_event` refused the change as closed. A mistyped end date could never be corrected after it went by.
- **Migration `0158-edit-ended-appointments`.** The organizer may change a scheduled appointment at any time. Moving the times asks invitees to answer again only when the appointment is still upcoming after the change. A cancelled appointment stays closed.
- **Calendar panel.** Opening a personal appointment, or an event the person was invited to, reads the appointment in full. The panel shows the kind of event with Edit, Cancel appointment and Open as icon buttons, then the date, time, time zone and repeat pattern, then guests with their replies, and Yes / Maybe / No pinned to the bottom for an invitee. Edit opens the change form in the panel. Saving, cancelling and replying refresh the calendar.
- **Appointment page.** Edit and Cancel appointment are header actions. The change form opens on Edit instead of always showing. Edit and cancel stay available after the appointment ends. Replies and "Add to calendar" remain for appointments still to come.
- **Shared behavior.** `useAppointmentEditor` (`apps/web/src/lib/appointment-editor.ts`) holds the reads and commands for both surfaces, so an appointment behaves the same wherever it opens.
- **Brentwood.** Pinned to `4c17df90` (Calendar: a standard event panel and editable appointments), built from Brentwood main after `402b69dd`.

## Verification

- Web typecheck, lint of the changed files, `brentwood:check`, `brentwood:audit`, `brentwood:pages`, `architecture:check`, `migrations:check` and the web tests (323) pass.
- `compile_schema.py --check` matches; the manifest registers 0158 after `0157-organization-curriculum`.
- Brentwood: Storybook interaction tests for the calendar and appointment stories (21), `test:foundations`, `test:package` and the build pass at `4c17df90`.
- Rehearsal on a Neon branch of primary (`rehearse-0158-edit-ended-appointments`), each run rolled back, with the session check stood in for the product owner: the product owner's ended appointment was refused as closed before 0158 and changed after it; exact replay, stale times (40001), end before start, a move into the future, audit rows and grants behaved as intended; with the actor set the command returned the changed appointment and issued no notice. The branch was read back unchanged.
- Not run: the API integration journeys and browser regression, which need PostgreSQL and run in CI.

## Remaining work

- 0158 was applied to primary afterwards ([primary 0158](2026-12-20-primary-0158.md)); the rehearsal branch was deleted. Confirm the web release.

## References

- [WS-CALENDAR](../../work/CALENDAR.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Migration](../../../../packages/database/schema/forward/0158-edit-ended-appointments.sql)
