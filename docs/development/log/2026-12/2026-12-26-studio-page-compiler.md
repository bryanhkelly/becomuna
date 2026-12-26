# Website studio compiler page types

Date: 2026-12-26. Owner directed behind-the-scenes Launch Studio website work and asked that the studio experience and flow stay as they are.

## Meaningful changes

`compileStudioWebsite` still reads the same draft fields and saves the same page ids. About stays editorial. Leadership is compiled as a directory, with the welcome in the page description and a named leader as a person when one was entered. Contact is compiled as a contact page whose description is the existing contact field. Programs stays a collection bound to open-registration offerings, with a confirmation notice and no invented program items. `restoreStudioDraft` reads those new descriptions and still restores an earlier editorial Leadership or Contact revision from its item summaries. No studio step, field, settings route or Brentwood screen changed.

The production renderer pin remains reference 1.17.0. This change does not vendor 1.18.0 and does not add a migration.

## Verification

`apps/web` typecheck passed. `apps/web` tests: 393/393, including the studio tests that render every pinned design for full and minimal drafts, restore saved and earlier editorial revisions, and draw every wireframe page. Prettier check passed for the two changed web files.

## Remaining work

Draft and saved previews still do not bind live offerings. `public_website_offerings` requires a published hostname, and a site-scoped unpublished read would need a coordinator-allocated migration. Adopting reference 1.18.0 is a separate pin, catalog and migration decision. Publication remains separate from permission to open the site or enroll learners.

## References

- `apps/web/src/lib/website-studio.ts`
- `apps/web/tests/website-studio.test.ts`
- [Website studio previews](2026-12-23-website-studio-previews.md)
