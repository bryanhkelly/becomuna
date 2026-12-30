# Attendance letters, withdrawal reasons and state codes

Date: 2026-12-30 UTC. The last part of the school office work the product owner asked for. Implemented on `claude/school-office-records`; not merged or deployed.

## Meaningful changes

- **Letters.** A school sets the days missed that call for a letter and its wording. The Attendance page lists who is due one, sends them, and keeps each copy sent.
- **Families.** A guardian whose authority covers attendance reads the letters on My Family and is notified by the existing notification pipeline.
- **Printing.** Staff download the letters shown as a spreadsheet for a mail merge.
- **Withdrawals.** Ending an enrollment now asks for a standard reason or the school's own state code. The School year page lists who left and what is missing.
- **API.** `POST /enrollments/{enrollmentId}/exit` takes a reason or code in place of `kind`. Requests that send only `kind` still work, and those students are listed as missing a reason.
- **Database.** Migration `0268-attendance-letters-and-exit-codes` was numbered during the December 30 integration.

The rules are in [Attendance](../../../product/ATTENDANCE.md) and [Student information](../../../product/STUDENT-INFORMATION.md).

## Verification

- `attendance_letters_and_exit_codes.sql` proves which letter is due, that none is sent twice, who is told, and how reasons and codes fit together; rolled back.
- `attendance-letters.test.ts` runs every operation over HTTP, with two people sending at once, replay, conflicts, and guardian, finance and outside callers.
- `apps/web/tests/school-letters.test.ts` covers the choices staff see and the download.
- A production build in Chromium added a letter, sent it, recorded a mailed copy, added a code, ended an enrollment and read the letter as a guardian. This is not yet part of the browser regression.

## Limitations

- Letters are sent by a person; none goes out by itself.
- There is no print layout or PDF, and one letter has one wording and language.
- An adult student does not see their own letters in the app.
- The list of students who left is on screen only; there is no state report file.
- Enrollments that ended before this have no reason until staff add one, and those ended before exits were recorded cannot have one.

## Remaining work

- The migration numbers on main, merge, then primary, which needs separate owner authorization.

## References

- [Attendance](../../../product/ATTENDANCE.md)
- [Student information](../../../product/STUDENT-INFORMATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
