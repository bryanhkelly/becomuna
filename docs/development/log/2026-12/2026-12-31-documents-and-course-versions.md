# Missing files, and a new version of a course written by hand

Date: 2026-12-31. The product owner's requirements for documents (P09) and one curriculum system (P03), with the page exports Brentwood already approved. Not merged, and applied to no shared database.

## Meaningful changes

Migration `0315-documents-and-course-versions` (release first) adds the table `communication_message_files` and functions, and changes no stored row.

- **New version of a course.** `getCourseVersionOutline` and `reviseCurriculum`, with Start a new version on the course. What stays in the course keeps its guides, instructions, files, objectives, planned work and session plans. Classes stay on their version. An imported course is refused and says to import the next revision of its plan.
- **Files in messages.** `listMessageFiles`, `reserveMessageFile`, `finishMessageFile`, `downloadMessageFile`, and `fileIds` on a posted message. Only in a private conversation between two adults. A conversation with anyone who may be under 18, or about a child, takes none.
- **Issued certificates.** `downloadIssuedCredential` opens the file of a certificate or badge for the staff who could already list it. Documents on a person and a class name them.
- **Course plan files.** Organization documents name the files of each plan's newest import, and open them through `createCurriculumPlanFileDownload`.

Two operations nearby still have no screen, on purpose. `publishCurriculumSupplement` stores only a title, so nobody could open what it adds. `cancelFileUpload` is not needed: an upload nobody finishes ends by itself.

## Verification

On a disposable PostgreSQL 16, under the restricted role:

- New suites `curriculum-revision` and `message-files`; `credential-verification` and `record-documents` cover the certificate and plan files. Each new operation has an accepted and a refused request.
- `private-messages`, `organization-curriculum` and `program-pathways` pass.
- Scenario `documents_and_course_versions.sql`: a hidden message hides its file, a corrected birth date closes it, and a new version starts only from the newest published one.
- The production build in a browser at 1280 and 390 pixels: a new version started and opened for writing, and a file chosen, refused for its type, sent and opened by the other person.
- Not exercised: the full browser regression and CI.

## Remaining work

- Files in conversations with or about anyone under 18 wait for the product owner.
- The certificate administration page has no place for a button on an issued row, and the message composer none for files. Both need Brentwood.
- Staff files and course details without a package.
- A shared read of a reported message's files for its reviewers.

## References

- [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md)
- [Messaging and collaboration](../../../product/MESSAGING-AND-COLLABORATION.md)
- [Learning and instruction](../../../product/LEARNING-AND-INSTRUCTION.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
