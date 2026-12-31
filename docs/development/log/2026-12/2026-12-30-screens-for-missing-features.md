# Screens for four features that had none

Date: 2026-12-30. Base revision `e26cb315f`. Items 1, 2, 3 and 7 of [the feature list](2026-12-30-feature-tracing.md). Migration `0277-submitted-file-names` is written and not applied to primary.

## Meaningful changes

- **Upload a document where a form asks for one.** The document list on five forms (reporting coverage, learner credential access, gradebook sharing, launch sources and website approval) has an **Upload a document** button. It opens beside the form, keeps what is filled in, and chooses the new document. The person who first uploaded a document can add a newer version of it instead.
- **Questions from visitors.** The website page says whether the public form is on, what it asks and where messages go. A person can turn it on and change its wording. It warns when the server has no website form key, because messages can then be refused. It also says that the form cannot be turned off on its own: no operation does that.
- **Files for learners.** A teacher adds, opens and removes files on a draft assignment. Publishing fixes them, and the page says so.
- **Open the file you sent.** A learner's earlier work lists its files, and each opens. Teachers already could open them.
- Three faults fixed in the API:
  - A learner could not open their own file after the due date.
  - Changing the wording of a website's question form created a second form, and the website's own pages then showed none.
  - A teacher could not change the files of a draft that held a colleague's file.
- Three reads were missing: the files of an assignment for its teachers, the forms of a website, and the document a version belongs to.

## Verification

- `scenarios/submitted_file_names.sql` passed after the scenarios before it, and all the scenario files in the runner's list passed one by one, on a disposable PostgreSQL 16 database. The runner's other steps, including concurrency, were not run.
- Web and API unit tests passed. `missing-screens.test.tsx` covers the four screens.
- Accepted and refused requests were added to `learning-journeys.test.ts` and `launch-workflows.test.ts`, and turning on the question form to the browser regression. **None of these has been run.** Nobody has looked at the screens in a browser.
- The browser regression has no file storage, so it does not upload a file.

## Remaining work

- **Decide who may upload documents.** Uploading needs the registrar's permission. The people who usually fill in these forms, organization administrators and site leaders, do not have it unless they are registrars too. They are told that a registrar can upload the document. Widening the permission is the product owner's decision.
- `0277` follows `0274` here. When `0275` and `0276` land, its wrapper must follow the one before it. Until then `migrations:check` reports the gap, and `docs:check` reports the next number in `STATE.json`.
- Apply `0277` before the API release that uses it.
- Set `WEBSITE_INQUIRY_SECRET` in production.
- Files are shown by type and size. The name a file had is not stored.
- Brentwood's Website & Brand page has no place for the question form, so it sits below the page, outside its main region.

## References

- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Website pictures and the inquiry secret](2026-12-30-website-pictures-and-inquiry-secret.md)
