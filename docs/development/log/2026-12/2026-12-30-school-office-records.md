# Emergency contacts, households and siblings at the front desk

Date: 2026-12-30 UTC. The product owner compared the school office with PowerSchool and Infinite Campus and asked for nine gaps and three small fixes to be closed. This is the first part. Implemented on `claude/school-office-records`, on top of the front desk; not merged or deployed.

## Meaningful changes

- **Emergency contacts.** Families and the office list who to call, in order. A guardian with custody can also let a contact collect the student. A call can name the contact who was reached.
- **Households.** A student's homes, with address, phone and who lives there.
- **Siblings.** The desk signs siblings in or out together, all or none, under each one's own pickup permission.
- **Later classes.** The site attendance roster shows when the desk signed a student in or out around a class, and suggests a mark.
- **Report card calendar.** It says official records are off instead of showing a "not found" error.
- **Grades links.** A guardian whose relationship does not cover grades is not offered them.
- **Attendance list.** Record links appear once for each student, so no two link groups share a name.
- **Database.** Migration `0259-school-office-records` is a number for this branch; the real one is claimed on main before merging. It adds one table and four columns, and goes before the API release.

The rules are in [Attendance](../../../product/ATTENDANCE.md).

## Verification

- `school-office-records.test.ts` runs every new operation over HTTP, accepted and refused, with replay, conflicts, another school's student, and finance and outside callers.
- `school_office_records.sql` proves what needs several students: siblings, households, two guardians' separate contacts, call order, and the note for classes before, during and after an absence; rolled back.
- `apps/web/tests/school-office.test.ts` covers which siblings are offered, the teacher's note, and phone numbers.
- A production build in Chromium added a contact as a guardian, signed two siblings in and out, refused a collector named for one of them, saved a household and opened the report card calendar with official records off. This is not yet part of the browser regression.

## Limitations

- Only the site attendance roster shows the desk's note; the class roster does not.
- A household phone and address do not update the contact details a guardian keeps on their own account.
- The teacher's screen was not opened in a browser with a desk entry; the scenario proves what it reads.

## Remaining work

- Its migration number on main, merge, then primary, which needs separate owner authorization.

## References

- [Attendance](../../../product/ATTENDANCE.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
