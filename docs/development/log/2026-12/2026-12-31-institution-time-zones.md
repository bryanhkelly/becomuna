# Institution, site, event and reader time zones

Dates, times and deadlines now follow one written rule for whose clock decides. Migration `0286-institution-time-zones`, not applied to primary.

## Meaningful changes

- **The rule.** [Time zones](../../../product/SCHEDULING-AND-CALENDAR.md#time-zones) says which zone decides what, and what a screen shows when an event's clock differs from the reader's.
- **Web.** `lib/calendar-time.ts` is the one place that turns moments into days, ranges and typed times. Home, My Calendar, the workspace calendar, daily agendas, attendance, the school office, exits, letters, class sessions, assignment due dates, organization events, closures and reports use it. The day no longer comes from the browser's own clock, and a day is no longer assumed to be 24 hours. `formatMonth` had no users left and is removed.
- **Classes elsewhere.** A calendar entry in another zone shows the reader's time and then the time there. Session, closure and organization event forms take the place's time and name it.
- **Session.** The session says the workspace's zone (`workspace.timeZone`), and calendar reads say each entry's (`timezone`).
- **Database.** Classes on consecutive days keep their clock time over a daylight-saving change, use a calendar in the program's zone and are never put on a person's own calendar. An attendance day counts once it has begun at one of the program's sites. A diploma carries the institution's date. A family's calendar and My Calendar place due dates and days by the institution's zone.

## Verification

VERIFICATION

## Remaining work

- Program registration windows are stored but nothing enforces them, so there is no working registration or application deadline. Whoever owns programs and admissions needs to settle this before a program relies on one.
- Brentwood's class creation form cannot name whose clock its times are on. It uses the reader's.
- A public program page shows its dates on the reader's clock, because the public read does not name the program's zone.
- Still in UTC: weekly buckets of the program overview, and the dates of adult age checks and official record reviews.
- Later round: a check for clashes before a class session is scheduled, free-time suggestions, weekly class patterns, waitlisted appointments, equipment booking, room-use reporting and two-way calendar synchronization.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md), Dates
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
