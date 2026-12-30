# The school office has a front desk

Date: 2026-12-30 UTC. The product owner asked for work on the K-12 school office, following the approaches of PowerSchool and Infinite Campus. The office could not record a late arrival or early departure, log a call about an absence or see who misses too much school. Implemented on `claude/sleepy-sagan-vadwci`; not merged, migrated or deployed.

## Meaningful changes

- **Front desk.** The Attendance page shows the day's totals and a searchable list, and opens a student to sign them in, sign them out or log a call.
- **Release.** Signing out follows the classroom's pickup and custody rules, and closes the room the student was in.
- **Attendance.** Each entry updates the day's official attendance in the same transaction. `record_daily_attendance_decision` also accepts an office entry as evidence.
- **Attendance concerns.** Students at 5% and 10% of days missed, worst first.
- **API.** Seven operations under `/api/v1/school-office`, using the existing attendance permissions.
- **Layout.** The panels on the Attendance page take the full width instead of sharing columns.

The rules are in [Attendance](../../../product/ATTENDANCE.md).

## Verification

- `school-office.test.ts` runs every operation, accepted and refused, over HTTP on a disposable PostgreSQL 16: replay, conflicts, custody hold, wrong collector, another school's student, and guardian, finance and outside readers.
- `school-office-front-desk-scenario.sql` proves the room release, adult sign-out and each absence threshold under the application role; rolled back.
- `apps/web/tests/school-office.test.ts` covers school time across time zones and clock changes.
- A production build in Chromium logged a call, signed a student in and signed them out with a collector; axe found no violations at phone width. This is not yet part of the browser regression.

## Remaining work

- A migration number claimed on main. Then the logical model gains the two tables, the wrapper is registered release first because it changes an existing command, and the scenario joins the runner. Until then the test loads the candidate itself.
- Later office work: withdrawal with exit reasons, behavior incidents, immunization compliance, emergency contacts and a visitor log.

## References

- [Attendance](../../../product/ATTENDANCE.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
