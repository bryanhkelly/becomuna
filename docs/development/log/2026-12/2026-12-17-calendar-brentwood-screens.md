# Calendar and event screens on Brentwood

## Meaningful changes

This is WS-CALENDAR slice 5, part one, committed directly to main by the product owner's direction.

- **Events directory.** The new route `/events` is shown in navigation to people with `manage_organization` or `write_event` in an operation. It lists the operation's organization events as a Brentwood `AgendaList`, in each event's own time zone, and creates drafts with kind, visibility, description and times.
- **Event page.** `/events/:eventId` uses Brentwood `EventProfilePage`. It has:
  - publish for drafts;
  - a details form for title, visibility and description;
  - a reschedule form that keeps any reserved room;
  - a confirmed cancel.

  Commands send the expected revision or the expected current times.

- **My Calendar.** It now shows a Brentwood `MonthCalendar` with the selected day's agenda, followed by an `AgendaList` for the month. The month and source controls are unchanged. Entries open the existing destinations.
- **Workspace calendar.** It now uses `AgendaList`. The local `CalendarAgenda` component is removed.

## Verification

Web `typecheck`, `lint`, `format` and `brentwood:check` pass, as do the web unit tests (182 of 182). There was no browser or production-build run, and no canonical CI result has been read yet.

## Remaining work

- Slice 5:
  - a week view;
  - room selection in the event editor, which needs a site and space read;
  - a public event page;
  - the "Add to calendar" ICS download;
  - registering the calendar families in Brentwood SDK reconciliation.
- Invitee selection on the new appointment page.

## References

- [WS-CALENDAR](../../work/CALENDAR.md)
- [Brentwood integration audit](../../../engineering/BRENTWOOD-INTEGRATION-AUDIT.md)
