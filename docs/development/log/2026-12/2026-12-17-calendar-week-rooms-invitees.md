# Calendar week view, room choice and invitee search

## Meaningful changes

This is WS-CALENDAR, finishing slices 4 and 5 screens, committed directly to main by the product owner's direction.

- **Migration `0109-calendar-lookups`.** It adds functions only and guards on the `0108-website-template-install-renderer-identity` ledger row.
  - `organization_event_rooms(operation, starts, ends, event)` lists active rooms at the operation's sites that are valid for the whole interval. `available` is false when a held or confirmed reservation overlaps, ignoring the event's own reservation. It returns nothing unless the actor may manage organization events for the selected operation. The authorization check fails closed (`IS NOT TRUE`).
  - `personal_calendar_invitee_search(operation, query, limit)` finds active people who take part in the operation, by profile display name or given and family name. The query needs 2 to 100 characters, and `%`, `_` and `\` are matched literally. It never returns the actor, and it returns nothing unless the actor takes part in the operation.
- **API.** `listOrganizationEventRooms` (GET `/api/v1/organization-events/rooms`) in the organization module, and `searchMyCalendarInvitees` (GET `/api/v1/me/calendar/invitees`) in the workspaces module. OpenAPI and the SDK are regenerated.
- **Web.**
  - My Calendar has a Month and Week switch. Week shows a Brentwood `WeekCalendar` time grid and agenda, queries only that week, and downloads the week as `.ics`.
  - The organizer event page has a Room panel. It lists rooms at the event's site that are free for the event's times, plus the current room, and applies the choice through the existing reschedule command.
  - The new appointment screen has an `InviteePicker`: a Brentwood `Combobox` backed by server search, with up to 25 removable invitees.

## Verification

- The schema compiles and matches the model. The numbered chain applied 0109 on the disposable migration database.
- A rolled-back SQL smoke with stubbed authorization helpers: an unauthorized actor gets no rooms; retired rooms and another operation's sites are excluded; the search finds operation members only, excludes the actor and people outside the operation, refuses one-character queries and treats `%` literally.
- `status:repo`, `foundation:check`, `contracts:check`, `sdk:check`, `typecheck`, `lint` and `format` pass. Web unit tests pass (209 of 209).
- Not done: room availability under an overlapping reservation, HTTP or browser runs, and canonical CI.

## Remaining work

- A public-visibility database scenario.
- Calendar, event, conference and room families in Brentwood SDK reconciliation.
- Slice 6 notifications.
- End-to-end acceptance on a production build.
- Primary application of 0108 needs separate owner authorization.

## References

- [Work specification](../../work/CALENDAR.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
