# Documents on the record they belong to

Date: 2026-12-31. Base revision `e1d573ddc`. Adds migration `0301-record-documents`. Not applied to primary, and not yet merged.

## Meaningful changes

- **On the record.** A person's record and a class's staff page have a Documents section. It is the Documents list asked for one person or class, from the same read, so it shows nothing its reader could not already open. The class page's Lesson guides tab, which fell back to Overview, opens again.
- **Class staff.** Teachers find the files on their classes' assignments and the released files of the curriculum. A teacher opens a file a colleague attached; before, only the person who added it could.
- **Names.** An upload keeps the name the file was sent with, and learners, teachers and saved copies show it. Learners open an assignment file with one button instead of preparing it and then following a link. Older files say what they are and have no name.
- **Uploaded documents.** Documents staff uploaded are listed under Organization documents, can be opened, show their versions and take a newer one. Staff who may upload can do it from Documents. A launch source opens its document instead of showing an identifier.

## Left out on purpose

- A document that is evidence about a person (a grant, an exception, safeguarding) is in no list, for its uploader too.
- An uploaded document no launch uses opens only for the person who uploaded it.

## Verification

- `scenarios/my_documents.sql` passed on disposable PostgreSQL 16 with the new sources, the person and class filters, withheld evidence, unchecked files, removed roles and sources, and names.
- `record-documents.test.ts` passed under the restricted role: accepted and refused requests for each new operation. `learning-journeys`, `family-materials`, `admission-records`, `launch-workflows` and `curriculum-planned-work` passed.
- API, web and SDK unit tests passed.

## Remaining work

- Not run: the full API integration suite, the full migration replay and the browser regression. No screen was seen in a browser. The list was not timed with many files.
- Apply `0301-record-documents` to primary before the API release that reads it.
- Messages take no attachments.
- Staff cannot open an issued certificate file, so it is not on the person's record.
- Files of a curriculum plan open on the plan's page and are not in Documents.
- Brentwood has no page made for documents. The page uses `DirectoryPage`.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Learning and instruction](../../../product/LEARNING-AND-INSTRUCTION.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
