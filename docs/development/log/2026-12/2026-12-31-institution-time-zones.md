# Institution, site, event and reader time zones

Dates, times and deadlines now follow one written rule for whose clock decides. Migration `0287-institution-time-zones`, not applied to primary.

## Meaningful changes

- **The rule.** [Time zones](../../../product/SCHEDULING-AND-CALENDAR.md#time-zones) says which zone decides what, and what a screen shows when an event's clock differs from the reader's.
- **Web.** `lib/calendar-time.ts` is the one place that turns moments into days, ranges and typed times. Home, My Calendar, the workspace calendar, daily agendas, attendance, the school office, exits, letters, class sessions, assignment due dates, organization events, closures and reports use it. The day no longer comes from the browser's own clock, and a day is no longer assumed to be 24 hours. `formatMonth` had no users left and is removed.
- **Classes elsewhere.** A calendar entry in another zone shows the reader's time and then the time there. Session, closure and organization event forms take the place's time and name it.
- **Session.** The session says the workspace's zone (`workspace.timeZone`), and calendar reads say each entry's (`timezone`).
- **Database.** Classes on consecutive days keep their clock time over a daylight-saving change, use a calendar in the program's zone and are never put on a person's own calendar. An attendance day counts once it has begun at one of the program's sites. A diploma carries the institution's date. A family's calendar and My Calendar place due dates and days by the institution's zone.

## Verification

On the merge with `0286-finish-launch-and-retire-room`:

- Passed: formatting and lint on changed files, typecheck, `sdk:prepare`, `db:verify`, `db:apply`, `migrations:check`, `architecture:check`, `features:check`, `brentwood:check`, `brentwood:pages`, 773 web unit tests, 505 API unit tests and the whole scenario runner.
- `calendar-time.test.ts` covers days of 23 and 25 hours, skipped and repeated clock times with the moments PostgreSQL gives, clocks that change at midnight, classes in another region and day boundaries. Before the merge the web tests also ran on machines set to Tokyo and Honolulu; one older test assumed UTC and was corrected.
- `scenarios/institution_time_zones.sql` covers the database rules, and `institution-time-zones.test.ts` the accepted and refused requests under the restricted role.
- Integration files that use the changed functions passed one at a time: launch and room actions, organization journeys and reference workflows. School office, attendance letters, study groups, communications, program configuration and organization structure passed on the earlier merge with `0285-curriculum-planned-work` and were not repeated.
- **Failing:** `launch-workflows.test.ts` passed on the first merge, then failed twice. The calendar subscription feed ran into the statement timeout and answered 500. PostgreSQL compiles the calendar query (JIT), which took 7 to 9 seconds for three entries, against 0.04 seconds without it. The function before this migration takes as long. With JIT off the file passes. Commit `cdab8517a` on `work/db-baseline` turns JIT off for every API transaction and is not in this branch.
- The migration wrapper on the 0286 schema gave the same schema as a fresh build. It refuses to run without 0286 and refuses a second run.
- `docs:check` reports one error: `STATE.json` must name `0288` as the next migration id. The coordinator changes that file.
- Not run: the rest of the integration suite, the browser suite and the production build. Nobody has looked at the changed screens in a browser.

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
