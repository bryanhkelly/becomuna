# Year-end rollover

Date: 2026-12-30 UTC. The second part of the school office work the product owner asked for. Implemented on `claude/school-office-records`; not merged or deployed.

## Meaningful changes

- **Rollover.** On the school year page, a registrar chooses the year that is ending and the next one. Each grade is promoted, kept, graduated or left out, with a different choice for one student where needed. Next grades are suggested, and nothing changes until it is confirmed.
- **All or nothing.** The request names every student and the grade the registrar saw. If any has changed, nobody is moved.
- **Graduating.** Ends the enrollment as completed. It opens on the year's last day, once the student's classes are finished, and does not issue a diploma.
- **Undo.** Puts back every placement and enrollment, until the new year has attendance or a student has changed.
- **Database.** Migration `0266-school-year-rollover` was numbered during the December 30 integration. It starts using `academic_progression_decisions`, which existed but had no reader or writer.

The rules are in [Student information](../../../product/STUDENT-INFORMATION.md).

## Verification

- `school_year_rollover.sql` promotes, retains and graduates three students, proves each refusal, compares every placement before and after an undo, and closes the undo once a student changes or attendance exists; rolled back.
- `school-year-rollover.test.ts` runs every operation over HTTP with replay, a conflicting retry, a second attempt and callers without the permission.
- `apps/web/tests/school-rollover.test.ts` covers suggested grades and a student's own choice.
- A production build in Chromium showed the plan, was refused an early graduation, promoted one student and undid it. This is not yet part of the browser regression.

## Limitations

- A student keeps the same program enrollment. A school that makes a new program for each year still enrolls students into it separately.
- Next year's classes are not scheduled or filled.
- One rollover holds up to 5,000 students.

## Remaining work

- Its migration number on main, merge, then primary, which needs separate owner authorization.
- The rest of the school office work: behavior incidents, immunizations, medication, attendance letters and withdrawal reasons.

## References

- [Student information](../../../product/STUDENT-INFORMATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
