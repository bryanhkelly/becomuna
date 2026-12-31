# Release eight: classrooms in several rooms, session attendance, course records and earlier learning

Migrations 0306 to 0312 and their application code, integrated on one revision. The slices have their own entries; this one records the integration.

## Meaningful changes

- **One attendance rule.** Two pieces of work had changed who may record session attendance. `session_attendance_access` now decides it for every command, the site roster and the Work queue. Only an absence needs a reason, as the product owner decided.
- **Course records in the data model.** The eleven tables of 0309 to 0311 were missing from the logical model and four had composite primary keys. They now have single-column keys and are verified with everything else. A lesson's facilitator guide is its own table.
- **Substitutes.** A room facilitator may run a session since 0308, but is not offered as a substitute teacher.
- **Staff files.** Reading a lesson's staff file and reading a curriculum file had the same function name with different meaning; the lesson one is now `read_lesson_staff_file`.
- **SHCU packages.** All five carry staff kits, course details and explained answers.

## Verification

- API integration suite in three parts, each on its own PostgreSQL 16 with the collation GitHub uses: 204 tests. Two failed and passed after a correction, in runs of their own files: one exact comparison did not expect the new `language` field, and a room facilitator was offered as a substitute.
- Browser suite on the production build: 10 personas, 61 destinations, 224 checks. It ran before the substitute correction, which changes one database function.
- Database scenarios, unit tests, builds, size limits and every static check passed on the released revision.
- Nobody has looked at the new screens beyond what the browser suite opens.

## Remaining work

- Apply 0306 to 0312 to primary after this release is live, once they pass on a duplicate of production, as the product owner asked. 0309 copies existing course plans; primary had no course version when this was written.
- A reason for an absence is kept in the audit record only. No screen shows it yet.

## References

- [Classroom Connect rooms](2026-12-31-classroom-connect-rooms.md)
- [First program from start to finish](2026-12-31-first-program-from-start-to-finish.md)
- [Session staff attendance](2026-12-31-session-staff-attendance.md)
- [Course records](2026-12-31-course-records.md), [staff files](2026-12-31-course-staff-files.md) and [course details](2026-12-31-course-details.md)
- [Prior learning](2026-12-31-prior-learning.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
