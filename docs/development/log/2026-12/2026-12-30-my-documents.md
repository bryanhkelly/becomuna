# One place to find documents

Date: 2026-12-30. Base revision `1893d7d44`. Adds migration `0276-my-documents`, which adds functions only. Not applied to primary, and not yet merged.

## Meaningful changes

- **Documents page.** `/documents` lists the files a person may already open, newest first, with a search and a group: my documents, shared with me, class files, and organization documents. The group stays in the address; the search does not. People find the page from search, by its name or with "Find a document". The menus the product owner approved are unchanged.
- **One read.** `GET /api/v1/me/documents` answers a page at a time. It is an index: no file is copied or moved, and each source repeats the rule of the download that file already had.
- **Same downloads.** Each file opens through its own record's download, which checks again and keeps its own record of the opening. "Open the record" goes to the record when the person has a page for it.
- **What is listed.** Application papers, transcripts and diplomas, certificates and badges, purchased files, work a learner handed in, copies a school released, files of published assignments and class material, work handed in to a teacher, and site documents.

## Left out on purpose

- Guardianship and custody papers, for everyone. Staff also do not see application papers marked "other", because their kind does not say what they hold.
- Anything from health, safeguarding, student support or accommodations.
- Files with no download for that person today: a teacher's own assignment and class files, a child's handed-in work for a guardian, and a seller's own files. Recordings and report cards are not files here.

## Verification

- `scenarios/my_documents.sql` passed on disposable PostgreSQL 16. For every source it checks the right person, another school, former staff, a revoked guardian and a revoked copy, and that drafts and unreleased class material stay out. It also asks each listed file's own database read for the same person, and every one allowed it. All 113 scenarios in the runner's list passed on the compiled schema.
- The migration applied after `0274`, refused to run before it, and refused to run twice.
- The route answered over HTTP for ten people through a restricted login made for that run.
- With 3,000 transcripts and 3,000 application papers, a registrar's list took about 0.2 seconds locally.
- API and web unit tests cover paging, the address of each record and download, search, and the empty and failed states.

## Remaining work

- Not run: the API integration suite, the full migration replay, and the browser regression. `family-materials.test.ts` now reads the list, signed in and signed out, but was not run.
- `0275` is held by other work, so `migrations:check` fails on this branch until `0276` is rebased on it.
- Apply `0276-my-documents` to primary before the API release that reads it.
- A learner's own handed-in file leaves the list when the assignment closes, because its download stops then.
- A guardian who was given a released copy can download it here but gets no link to a record page.
- Brentwood has no page made for documents. The page uses `DirectoryPage`.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
