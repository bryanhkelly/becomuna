# Calendar notifications, scenarios and reconciliation

## Meaningful changes

This is WS-CALENDAR slice 6, with the remaining slice 5 proof work, committed directly to main by the product owner's direction.

- **Migration `0114-calendar-notifications`.** It guards on the `0113-commerce-payment-reconciliation` ledger row.
  - `calendar_notice_recipients(event)`:
    - appointments (events on a personal calendar) reach participants who have not declined;
    - class sessions reach learners with an active class enrollment at the session start, plus guardians whose current authority includes attendance.
  - A trigger on `calendar_events` notifies that audience of a reschedule or a cancellation. It skips the actor who made the change, ignores title-only edits and ended events, and archives the recipient's open notices and reminders about the event.
  - `issue_calendar_reminders(limit)`, executable only by the communications worker, issues one reminder per recipient and start time in the 24 hours before. It records each reminder in `scheduled_reminders`. A moved event is reminded again at its new time, and a replay issues nothing.
  - The notification email purpose, title and enqueue functions now include calendar notices under the Schedule (`conference`) preference. The conference booking notice keeps its own enqueue.
  - Payloads carry identifiers, context and the start time only: no titles, names or descriptions.
- **Worker.** `communications:dispatch` issues reminders before the campaign and notification email passes, and reports the count.
- **SDK.** The notification vocabulary adds `calendar_change` (workflow, action required) and `calendar_reminder` (reminder), both in the Schedule category.
- **Web.**
  - The notification feed links appointment notices to the appointment, class session notices to the class, and family notices to `/family`.
  - The Schedule email preference now describes appointment and class session notices.
- **Scenarios.** These are registered in `run_scenarios.py`:
  - `public_organization_events.sql` proves the public reads leave out drafts, member and invited events, completed events, personal calendars, other organizations' events and unpublished websites, and that the unfiltered rows function is not executable by PUBLIC.
  - `calendar_lookups.sql` covers room availability with an overlapping reservation and with the event's own reservation, plus the invitee search rules.
  - `calendar_notifications.sql` covers recipients, actor exclusion, declined invitees, email enqueue, reminders, replay, archiving and worker-only execution.
- **Reconciliation.** Brentwood `reference:sdk --require-production` against this checkout:
  - Organization is 52 of 53 bound, and the one unbound operation is not a calendar operation.
  - Workspaces is 11 of 11.
  - The public event reads in Launch are bound.
  - The reference application binds no calendar operation. That work belongs to the Brentwood repository.

## Verification

- The schema compiles and matches the model. The numbered chain applied 0001 through 0114 on a fresh disposable database.
- The full `run_scenarios.py` suite passed on `becomuna_test_core` with the public-visibility and lookup scenarios. The notification scenario passed on the same database after 0114.
- `typecheck` and `lint` pass. Unit tests pass: SDK 67 of 67, web 210 of 210, API 322 of 322.
- Not done:
  - a communications worker run against a provider;
  - HTTP or browser runs;
  - canonical CI.

## Remaining work

- Brentwood reference calendar, event, conference and room families, in the Brentwood repository.
- End-to-end acceptance on a production build with synthetic personas.
- Primary application of 0109 and 0114 needs separate owner authorization.

## References

- [Work specification](../../work/CALENDAR.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
