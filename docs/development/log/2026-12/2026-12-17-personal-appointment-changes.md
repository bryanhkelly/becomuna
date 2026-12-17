# Personal appointments can be changed and cancelled

## Meaningful changes

WS-CALENDAR slice 4 on branch `claude/youthful-bohr-u4x5ai`, after `7c2ff1ec`.

- Candidate migration `0104-personal-calendar-changes` requires the 0098 ledger row and changes no tables. It adds two organizer-only commands on personal calendars:
  - `change_my_calendar_event` sets the title and times against the expected current times. Stale expected times fail as a serialization conflict. When the times move, every invitee answer returns to invited, because an answer to the old time no longer holds. A title-only change keeps answers. An exact replay returns the current record.
  - `cancel_my_calendar_event` marks the appointment cancelled. A repeat is a no-op.
  - Only the calendar owner can act. Invitees and other people get not found. Both commands audit `personal_calendar.event_changed` or `personal_calendar.event_cancelled`.
- The Workspaces module exposes `changeMyCalendarEvent` (POST `/api/v1/me/calendar/events/{eventId}/change`) and `cancelMyCalendarEvent` (POST `/api/v1/me/calendar/events/{eventId}/cancellation`). Both return the existing personal calendar event record. OpenAPI and the SDK are regenerated.
- Web:
  - My Calendar has a "New appointment" action, which opens `/me/calendar/events/new`. That page creates an appointment in the current operation and the viewer's time zone.
  - The appointment page shows the organizer a change form and a confirmed cancel action. Participants see the changed or cancelled state through the existing read.

## Verification

- The schema compiles and matches the model.
- A rolled-back runtime pass on a disposable database, with the session, workspace and operation-person checks stubbed, covered:
  - create;
  - a title-only change that kept an accepted answer;
  - a stale change, refused;
  - a time move, which reset the answer to invited;
  - an invitee cancel, refused;
  - cancel, then a repeated cancel.

  It recorded created, two changed and cancelled audit actions.

- `contracts:check`, `sdk:check`, `foundation:check`, `brentwood:check`, `typecheck`, `lint` and `format` pass, as do the web unit tests (168 of 168).
- There are no committed scenario or HTTP tests, and no canonical CI run.

## Integration

At the product owner's direction, WS-CALENDAR slices 1, 2 and 4 merged to main. Main had registered `0097-session-plan-facilitators`, `0100-commerce-provider-payments` and `0101-account-session-administration`, and holds `0098` for LiveKit and `0099` for the notification feed. Following the commerce precedent, the calendar migrations take the next free ids after the latest registered one, and chain from `0101-account-session-administration`: room exclusion is `0102-room-reservation-exclusion`, organization events `0103-organization-events` and personal appointment changes `0104-personal-calendar-changes`. The reservations are unchanged. Canonical CI runs on main after the merge.

## Remaining work

- The create screen cannot add invitees yet. No person lookup exists for personal appointments. The API already accepts invitee ids.
- The personal calendar time zone is fixed by its first appointment. A viewer in a different time zone gets that refusal from the existing create command.
- 0099 needs WS-00 allocation. Primary application needs separate owner authorization.

## References

- [WS-CALENDAR](../../work/CALENDAR.md)
- [Development coordination](../../README.md)
