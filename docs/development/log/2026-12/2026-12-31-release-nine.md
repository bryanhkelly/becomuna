# Release nine: the first program, how people join, documents and course versions

Migrations 0313 to 0315 and their application code, integrated on one revision. The slices have their own entries; this one records the integration.

## Meaningful changes

- Three branches written side by side are one release: the first program from registration to certificate (0313), registration policies and program invitations (0314), documents, files on messages and the next version of a course (0315).
- Registration and program pages show when and where a class meets and also how someone joins the program. Both slices changed the same pages; each class in a program that takes applications keeps its dates.
- No function is replaced by more than one of the three migrations, and none changes an existing row, except the currency USD, which 0313 adds where it is missing.

## Verification

- Typecheck, contract, SDK, schema, migration, architecture, documentation and Brentwood checks pass on the integrated revision, as do every database scenario, the unit tests, the migration, PDF, renderer and release checks, and the production build.
- API integration suite in three parts, 227 tests. One journey failed and was corrected: its program asked people to apply first, which the new rule holds them to, and community classes take open registration. A certificate that is published now reaches earlier finishers by itself, so issuing one by hand is tested for the case that remains, a replacement for one taken back.
- Browser suite on the production build: 10 personas, 61 destinations, 224 checks. `verify` and `browser-regression` passed on `79b2a346e`.
- 0313 to 0315 ran on a duplicate of production and then on primary, after API release `79b2a346e` was live. Both times the only rows added were the currency USD and the three ledger entries, no existing row changed, no program was given a registration rule, and the functions match a fresh build. The duplicate is deleted.

## Remaining work

- My Learning, the work list and the approved Brentwood pages follow in the next release.

## References

- [The first program without gaps](2026-12-31-first-program-gaps.md)
- [How people get into a program](2026-12-31-registration-policies.md)
- [Documents and course versions](2026-12-31-documents-and-course-versions.md)
