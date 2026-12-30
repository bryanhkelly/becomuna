# Behavior, immunizations, medicine and allergies

Date: 2026-12-30 UTC. The third part of the school office work the product owner asked for. Implemented on `claude/school-office-records`; not merged or deployed.

## Meaningful changes

- **Behavior.** Support staff record an incident, the action taken and family contact, then finish it.
- **Immunizations.** Health staff enter their state's requirements and each student's doses, exemptions and due dates, and see who is missing one.
- **Medicine.** Signed permissions, and doses given, refused or missed. A dose too soon after another is refused.
- **Allergies.** Health staff choose which alerts the front desk sees when it opens a student.
- **Families.** A guardian with health authority reads their child's record on My Family.
- **Access.** Behavior uses the student support permissions and the rest uses the student health permissions. Neither opens the other.
- **Database.** Migration `0267-student-care-records` was numbered during the December 30 integration. It starts using four tables that existed without a reader or writer.

The rules are in [Student information](../../../product/STUDENT-INFORMATION.md).

## Verification

- `student_care_records.sql` proves compliance across grades, expired answers, dose timing, what each permission opens and what the desk sees; rolled back.
- `student-care-records.test.ts` runs every operation over HTTP, with replay, conflicts, another school's student, and guardian, finance and outside callers.
- `apps/web/tests/student-care-records.test.ts` covers dose dates, grade ranges and times.
- A production build in Chromium added a requirement, an allergy, doses and a medicine, refused a dose too soon, finished an incident, showed the allergy at the desk and read the record as a guardian. This is not yet part of the browser regression.

## Limitations

- Teachers do not see allergies on class rosters; only the front desk does.
- Teachers cannot report an incident; support staff record it.
- A suspension does not mark attendance.
- A signed medication form is not uploaded; the record names who signed.
- Doses are entered by hand; there is no link to a state immunization registry, and vaccine spacing is not checked.
- Accepted family health updates do not become alerts by themselves.

## Remaining work

- Its migration number on main, merge, then primary, which needs separate owner authorization.
- Attendance letters, and withdrawal reasons with state codes.

## References

- [Student information](../../../product/STUDENT-INFORMATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
