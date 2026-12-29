# Graduation in the browser, and PDF files on Render

Date: 2026-12-29. Product-owner directed: "do all the things that dont need a decision. do the work in main", after the unchecked graduation screens and live PDF files were listed. Base revision `8a3932d0`.

## Meaningful changes

- **Browser journey** (`scripts/graduation-browser-journey.mjs`, run at the end of the browser regression): a registrar opens student records, makes a grade official, awards credit, confirms requirements and takes one back, approves a graduation, issues a diploma and a transcript, and releases a copy. The learner reads the same progress and downloads a transcript, a diploma and the released copy. Every file is checked to be a PDF. A guardian is told the record is not open to them and is shown none of it.
- **PDF files on Render**: the API build now installs the pinned headless browser inside `node_modules`, makes one PDF and records the result. A failure never stops the release. `GET /api/v1/health/ready` reports it as `document_files`.
- **Clearer refusals** when a student record cannot be created: the program is not set up as a school, or the person is not admitted or enrolled.

## Verification

- The graduation journey passed against the production web build, the canonical API and a disposable migrated database, with no blocking accessibility findings at 390 and 1440 px.
- The API unit suite (447), type checks, migration, architecture and documentation checks passed.
- The API build was run three ways: normally, as Render with the download refused, and as Render with the browser in place. Each finished; the last made a PDF at build time and again from the built service code.

## Limitations

- The browser download could not run in the development environment, which does not allow the download host. It was confirmed on Render instead: release `6cefb106` was live at 2026-12-29 07:59 UTC and reported `document_files` as `configured`, so its build made a PDF. No real transcript or diploma has been downloaded there, because primary holds no issued records.
- No product command creates a `delegated_representation` grant, so a guardian cannot open a child's report cards, transcripts, awards or graduation progress. Copies the school releases to the guardian are the only way today. (Superseded the same day by [guardians read official records](2026-12-29-guardians-read-official-records.md).)
- Official records can be turned on for any program, but only an operation of kind `school` can hold student records. Sites made from the sign-in page are of kind `other`.

## Remaining work

- Product owner: which guardians may read a child's official records, and whether programs other than schools keep them.

## References

- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
- [Academic records and credentials](../../../product/ACADEMIC-RECORDS-AND-CREDENTIALS.md)
- [Graduation and official records](2026-12-28-graduation-and-official-records.md)
