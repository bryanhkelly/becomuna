# Files and a second guide for a course's staff

Date: 2026-12-31. Second slice of phase 1 of the [curriculum to classroom design](../../intake/curriculum-to-classroom/DESIGN.md). The product owner: "the curriculum should provide teaching materials not just student materials", then "start phase 1". Built on the design's branch after the course records. Not merged, and applied to no shared database.

## Meaningful changes

Migration `0294-course-staff-files` (a provisional number, release first):

- A lesson can have a facilitator's guide beside its teacher's. Existing guides become the teacher's.
- A lesson can have files for staff, in their own table, `lesson_staff_files`. They are never part of an activity.
- One file is for staff or for learners. The database refuses a staff file as an activity, assignment, supplement, document, material, website, brand, presentation or knowledge file, and refuses the reverse.
- Imports load staff files, a delivery plan can require them, a review covers them, and the published manifest pins their rights, so a license to the course covers them. A course without them keeps the review digest and approval it had.
- A new revision keeps the staff files it still plans. A file that changes sides is not carried and is loaded again.

Package and API:

- `curriculum-plan/v1` lessons take two optional fields, `facilitatorGuide` and `staffAssetKeys`. Packages written before stay valid with the same digest.
- `listCourseLessonContent` returns both guides and the staff files. `writeLessonContent` takes the facilitator's guide, and leaves it alone when a request does not send it. `createCourseStaffFileDownload` opens a staff file for the course's authors, and for current staff of a class that uses the published course while its rights and license are current.
- Until the migration is applied, the release reads and imports as before and answers a package that uses the new fields with "try again later".

Screens: the lessons of a course and of a class show the facilitator's guide and, apart from the learner content, the staff files. Authors write the facilitator's guide. The imported plan marks staff-only files.

Also corrected: the pre-push hook checks only pushes to main and to a verify branch, so earlier pushes of this branch were not checked by it. Running its checks by hand found that hiding "Add a supplement" left `publishCurriculumSupplement` without a screen. It is now listed as not built until phase 5 of the design.

## Verification

On a disposable PostgreSQL 16:

- New suite `course-staff-files`: a course waits for a required staff file; authors read, open and edit; the class's teacher reads and opens; a buyer's teacher does the same under a paid license. A learner, a teenager in the class, their parent, a teacher of another class, another organization and its teacher get nothing from the lesson, class, planned work, document and import reads, and are refused by the staff, plan, upload and learner downloads, the last through every activity of the course. Using a staff file in another course or as a material for sale is refused.
- `course_records.sql` tries a staff file in each of the nine tables and one learner file as a staff file. All are refused.
- `curriculum-plan-import`, `curriculum-plan-usage`, `curriculum-planned-work`, `program-sites-and-requests`, `marketplace-sites`, `curriculum-refunds`, `organization-curriculum`, `learning-journeys` and `instruction-delivery` passed, with the plan and package unit tests.
- The browser regression passed later, at `7be3edd1`. It does not open a staff file.
- Not exercised: CI.

## Remaining work

- A facilitator assigned to a session but not to the class does not see the guides yet. Today's session, in phase 4, brings them there.
- The brief for agents names the new fields once a release that accepts them is live.
- Studio forms for adding staff files without a package come in phase 2.
- The rest of phase 1: course details, required lessons, answer explanations and the goals a question checks, with one validator.

## References

- [Course records](2026-12-31-course-records.md)
- [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
