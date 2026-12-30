# The school office has a front desk

Date: 2026-12-30 UTC. The product owner asked for work on the K-12 school office, following the approaches of PowerSchool and Infinite Campus. The office could not record a late arrival or early departure, log a call about an absence or see who misses too much school. Implemented on `claude/sleepy-sagan-vadwci`; not merged or deployed. The product owner then authorized claiming its migration number: 0253 is allocated and registered, and has not reached primary.

## Meaningful changes

- **Front desk.** The Attendance page shows the day's totals and a searchable list, and opens a student to sign them in, sign them out or log a call.
- **Release.** Signing out follows the classroom's pickup and custody rules, and closes the room the student was in.
- **Attendance.** Each entry updates the day's official attendance in the same transaction. `record_daily_attendance_decision` also accepts an office entry as evidence.
- **Excused lateness.** Official attendance shows whether a late or partial day was excused, from the desk's entries.
- **Attendance codes.** A school adds and retires its own codes on the Attendance page. The roster, corrections and front desk offer them, and official attendance shows them. Each stands for an existing state.
- **Work queue.** Registrars see the students to call today, and each opens on that student.
- **Families.** Students and guardians see whether a day was excused, and its code.
- **Enrolled days.** Absence is measured against the school days a student was enrolled, not the days somebody marked. Unmarked days are shown beside the figure.
- **Partial days.** Each entry keeps the class minutes the student missed. Missing half of the day's class time or more counts as a missed day.
- **Attendance concerns.** Students at 5%, 10% and 20% of days missed, worst first, with unexcused lateness.
- **Menu.** Front desk is in the registrar's menu, as the product owner approved on December 30. Student names open the student's page, and a Work queue link opens the desk on its day.
- **API.** Ten operations under `/api/v1/school-office`, using the existing attendance permissions.
- **Database.** Migration `0258-school-office-front-desk` adds four tables and their functions, and replaces `my_daily_attendance` and `personal_daily_attendance`. It is release first, because it changes what the attendance command accepts.
- **Layout.** The panels on the Attendance page take the full width instead of sharing columns.

The rules are in [Attendance](../../../product/ATTENDANCE.md).

## Verification

- `school-office.test.ts` runs every operation, accepted and refused, over HTTP on a disposable PostgreSQL 16: replay, conflicts, custody hold, wrong collector, another school's student, and guardian, finance and outside readers.
- `school_office_front_desk.sql` proves the room release, adult sign-out, class time missed, excused lateness and each absence threshold under the application role; rolled back.
- `apps/web/tests/school-office.test.ts` covers school time across time zones and clock changes, and `attendance-codes.test.ts` the choices offered.
- A production build in Chromium logged a call, signed a student in and signed them out with a collector. It also added two codes, marked the roster with one, signed a student in with the other and retired one; axe found no violations at phone width. This is not yet part of the browser regression.

## Remaining work

- Merge, API release, and then 0258 on primary, which needs separate owner authorization.
- Later office work: withdrawal with exit reasons, behavior incidents, immunization compliance, emergency contacts and a visitor log.

## References

- [Attendance](../../../product/ATTENDANCE.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
