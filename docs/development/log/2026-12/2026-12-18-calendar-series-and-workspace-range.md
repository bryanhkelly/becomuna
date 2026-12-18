# Repeating appointments and the workspace calendar range read

## Meaningful changes

This is WS-CALENDAR follow-up work ("do the deferred as well"), committed directly to main by the product owner's direction. Base revision `7486937e`.

- **Migration `0129-calendar-series-and-workspace-range`.** Its wrapper guards the `0128-session-security` ledger row.
  - `calendar_event_series` records the series: organizer, calendar, title, first start, duration in minutes, frequency (daily, weekly or monthly), interval (1 to 12) and count (2 to 52). `calendar_series_occurrences` links each sequence number to one ordinary calendar event. Both are forward-owned and closed to `becomuna_app`.
  - `calendar_series_start` adds the interval to the local wall-clock time in the series time zone. Weekly at 11:00 in America/Chicago stays 11:00 across the March change. Monthly from 31 January gives 28 February and 31 March.
  - `create_my_calendar_series` validates the request, refuses a series that would end more than two years after it starts, and creates each occurrence through `create_my_calendar_event` with a derived event id. Invitee, operation, time zone and notification rules therefore stay in one place. An exact replay returns the same occurrences; a changed request under the same series id is an idempotency conflict. The series creation is audited.
  - `my_calendar_event_series` returns series facts to a participant of the occurrence. `cancel_my_calendar_series_from` lets only the organizer cancel this occurrence and each later scheduled one that has not ended, through `cancel_my_calendar_event`, so cancellation notices and audit rows are unchanged.
  - `workspace_calendar_range` reads the actor's own schedule in one workspace operation for up to 186 days: class sessions (learning before teaching before facilitation, one row per session), conference bookings and supervision duties. It requires the operation to be in the resolved workspace and pages by a stable row key.
- **API (Workspaces).** `createMyCalendarSeries` (`PUT /api/v1/me/calendar/series/{seriesId}`), `getMyCalendarEventSeries`, `cancelMyCalendarSeriesFrom` and `listWorkspaceCalendar` (`GET /api/v1/workspaces/calendar`). OpenAPI and SDK are regenerated.
- **SDK.** `loadPersonalCalendar` takes an operation and a range and makes one paged server read instead of a read per source and per class. The record ids and destinations are unchanged.
- **Web.**
  - New appointment: a "Repeats" choice (does not repeat, daily, weekly, monthly), "Every" and "Number of appointments".
  - Appointment page: a "Repeats" fact and a "Cancel this and following" action with confirmation.
  - Workspace calendar: reads the server range. "Upcoming" covers the next 92 days; "Past and upcoming" adds the previous 92.

## Verification

- The schema compiles and matches the model. The numbered chain applied through 0129 on a fresh disposable database (PostgreSQL 16).
- `organization-journeys.test.ts` (API integration) passed with new WS01-10 checks: a weekly series of three is created with the first start as sent; an exact replay matches; a changed count is refused (409); series facts give sequence 2 with 2 scheduled following; an appointment with no series is 404; the invitee cannot cancel the series (404); the organizer cancels from the second appointment (2 cancelled, persisted states scheduled, cancelled, cancelled). The workspace range read returns 200 in the actor's operation, is refused for an operation outside the workspace, and rejects a range over 186 days (400).
- Unit tests: web 236, API 336, SDK 71, all passing. `typecheck`, `lint`, `contracts:check`, `sdk:check` and `foundation:check` pass.

## Primary application

On the product owner's authorization ("Apply 0129 to primary"), 0129 was applied to `becomuna_v1` at 2026-12-18 05:53 UTC. The primary ledger ended at 0128 with matching checksums beforehand. This session cannot resolve the Neon host, so the migration runner could not connect. The same work ran as one transaction through the Neon SQL interface: the runner's advisory lock 847300, the wrapper's 0128 guard and already-recorded check, the 22 statements of the forward file, and the ledger row with the manifest checksums. Readback: the ledger has 129 rows ending at 0129 with model `9e859038…` and schema `eb3bd45e…`. Both tables exist, `becomuna_app` cannot select from them, it can run the range read, and it cannot run the internal date helper. The monthly helper gives 28 February from 31 January on primary.

## Remaining work

- A person's personal calendar keeps the time zone of its first appointment, so a series in another zone is refused, as single appointments already are.
- Repeating organization events and editing a whole series at once are not done. Each occurrence is changed on its own.
- No browser regression was run for these screens, at the product owner's direction to keep verification light.

## References

- [Work specification](../../work/CALENDAR.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
